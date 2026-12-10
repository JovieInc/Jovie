'use client';

import { Button, CompositeField, HostDrawnInput, PlainButton } from '@jovie/ui';
import { useDebouncedValue } from '@tanstack/react-pacer';
import { useQuery } from '@tanstack/react-query';
import {
  CircleHelp,
  Layers,
  MessageCircle,
  Search,
  SlidersHorizontal,
  UserRound,
  X,
} from 'lucide-react';
import Link from 'next/link';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  getPlatformIconMetadata,
  SocialIcon,
} from '@/components/atoms/SocialIcon';
import {
  getShellListRowFrameClassName,
  ShellListRowButton,
  ShellListRowFrame,
} from '@/components/organisms/table/atoms/ShellListRowFrame';
import { type HeaderSearchAdapter } from '@/contexts/HeaderActionsContext';
import { queryKeys } from '@/lib/queries/keys';
import { cn } from '@/lib/utils';
import {
  buildHeaderSearchGroups,
  type HeaderSearchCatalog,
  type HeaderSearchResultGroup,
  type HeaderSearchResultItem,
  type SearchableRelease,
} from './header-search-results';
import { PillSearch } from './PillSearch';
import {
  FIELD_LABEL,
  type FilterField,
  HAS_VALUES,
  STATUS_VALUES,
} from './pill-search.types';

interface HeaderSearchSurfaceProps {
  readonly adapter?: HeaderSearchAdapter | null;
  readonly catalog?: HeaderSearchCatalog;
  readonly isLoading?: boolean;
  readonly searchLibraryAssets?: (
    query: string,
    signal: AbortSignal
  ) => Promise<readonly SearchableRelease[]>;
  /** Invalidates remote release results when the active artist changes. */
  readonly remoteSearchScopeKey?: string | null;
  readonly isOpen: boolean;
  readonly onOpen: () => void;
  readonly onClose: () => void;
  readonly className?: string;
}

const EMPTY_CATALOG: HeaderSearchCatalog = {
  conversations: [],
  profiles: [],
  releases: [],
};

const HEADER_SEARCH_DEBOUNCE_MS = 250;
const MIN_REMOTE_QUERY_LENGTH = 2;
// The library is the user's own and changes as they work, so repeat queries
// are reused only briefly.
const HEADER_SEARCH_STALE_TIME_MS = 30_000;
const HEADER_SEARCH_GC_TIME_MS = 5 * 60_000;
const NO_RELEASES: readonly SearchableRelease[] = [];

// Closed trigger chrome. It shares the open field's pill silhouette
// (CompositeField shape='pill') so opening Search does not change shape.
const headerSearchSurfaceChrome =
  'rounded-full border border-subtle bg-surface-0 shadow-[0_0_0_1px_color-mix(in_oklab,var(--color-border-subtle)_18%,transparent)]';
const headerSearchSurfaceWidth =
  'w-[13.5rem] max-w-[calc(100vw-2rem)] sm:w-55 lg:w-65';

/** Position of the scope key in `queryKeys.headerSearch.libraryAssets`. */
const HEADER_SEARCH_SCOPE_KEY_INDEX = 2;

function flattenGroups(groups: readonly HeaderSearchResultGroup[]) {
  return groups.flatMap(group => group.items);
}

function HeaderSearchResultIcon({
  item,
}: {
  readonly item: HeaderSearchResultItem;
}) {
  const provider = item.provider?.trim();

  if (provider && getPlatformIconMetadata(provider)) {
    return (
      <SocialIcon platform={provider} className='h-3.5 w-3.5' aria-hidden />
    );
  }

  if (item.kind === 'threads') {
    return <MessageCircle className='h-3.5 w-3.5' aria-hidden='true' />;
  }

  if (item.kind === 'entities') {
    return <UserRound className='h-3.5 w-3.5' aria-hidden='true' />;
  }

  if (provider) {
    return <CircleHelp className='h-3.5 w-3.5' aria-hidden='true' />;
  }

  return <Layers className='h-3.5 w-3.5' aria-hidden='true' />;
}

function getHeaderSearchResultRowClassName(isSelected: boolean) {
  return getShellListRowFrameClassName({
    interactive: true,
    isSelected,
    className:
      'system-b-table-row-shell flex min-h-10 w-full items-center gap-2 px-2.5 py-1.5 text-left last:border-b-0',
  });
}

interface SearchSelectableResult {
  readonly id: string;
}

interface ContextualSuggestion {
  readonly field: FilterField;
  readonly value: string;
}

function contextualFilterSuggestions(
  query: string,
  adapter: HeaderSearchAdapter | null
): ContextualSuggestion[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!adapter || !normalizedQuery) return [];
  const allowedFields = new Set<FilterField>(
    adapter.allowedFields ?? (Object.keys(FIELD_LABEL) as FilterField[])
  );
  const values: Record<FilterField, readonly string[]> = {
    artist: adapter.artistOptions,
    title: adapter.titleOptions,
    album: adapter.albumOptions,
    status: adapter.statusOptions ?? STATUS_VALUES,
    approval: adapter.approvalOptions ?? [],
    has: adapter.hasOptions ?? HAS_VALUES,
  };

  return (Object.keys(values) as FilterField[])
    .filter(field => allowedFields.has(field))
    .flatMap(field =>
      values[field]
        .filter(value => value.toLocaleLowerCase().includes(normalizedQuery))
        .map(value => ({ field, value }))
    )
    .slice(0, 5);
}

function HeaderGlobalSearch({
  catalog,
  adapter,
  isLoading,
  searchLibraryAssets,
  remoteSearchScopeKey,
  onClose,
  onOpenFilters,
}: {
  readonly catalog: HeaderSearchCatalog;
  readonly adapter: HeaderSearchAdapter | null;
  readonly isLoading: boolean;
  readonly searchLibraryAssets?: (
    query: string,
    signal: AbortSignal
  ) => Promise<readonly SearchableRelease[]>;
  readonly remoteSearchScopeKey?: string | null;
  readonly onClose: () => void;
  readonly onOpenFilters?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();
  const normalizedQuery = query.trim();
  const remoteScopeKey = remoteSearchScopeKey ?? '';
  const canSearchRemotely =
    Boolean(searchLibraryAssets) &&
    normalizedQuery.length >= MIN_REMOTE_QUERY_LENGTH;
  const [debouncedQuery] = useDebouncedValue(normalizedQuery, {
    wait: HEADER_SEARCH_DEBOUNCE_MS,
  });
  // While typing is still settling the key is the empty (disabled) query, so
  // the request for the superseded text is aborted on the next keystroke.
  const isQuerySettled = debouncedQuery === normalizedQuery;
  const remoteQueryText =
    canSearchRemotely && isQuerySettled ? debouncedQuery : '';
  const remoteQuery = useQuery({
    queryKey: queryKeys.headerSearch.libraryAssets(
      remoteScopeKey,
      remoteQueryText
    ),
    queryFn: ({ signal }) =>
      searchLibraryAssets
        ? searchLibraryAssets(remoteQueryText, signal)
        : NO_RELEASES,
    enabled: remoteQueryText.length >= MIN_REMOTE_QUERY_LENGTH,
    // Keep the last results on screen (re-filtered against the new text below)
    // while the next query loads, but never across an artist switch.
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[HEADER_SEARCH_SCOPE_KEY_INDEX] === remoteScopeKey
        ? previousData
        : undefined,
    staleTime: HEADER_SEARCH_STALE_TIME_MS,
    gcTime: HEADER_SEARCH_GC_TIME_MS,
    refetchOnWindowFocus: false,
    // Typed search: report "Search unavailable" at once instead of retrying.
    retry: false,
  });
  const remoteSearchPending =
    canSearchRemotely &&
    (!isQuerySettled ||
      remoteQuery.isFetching ||
      remoteQuery.isPlaceholderData);
  const remoteSearchFailed =
    canSearchRemotely && !remoteSearchPending && remoteQuery.isError;
  const remoteReleases =
    canSearchRemotely && !remoteQuery.isError
      ? (remoteQuery.data ?? NO_RELEASES)
      : NO_RELEASES;
  const effectiveCatalog = useMemo<HeaderSearchCatalog>(
    () => ({
      ...catalog,
      releases: searchLibraryAssets ? remoteReleases : catalog.releases,
    }),
    [catalog, remoteReleases, searchLibraryAssets]
  );
  const groups = useMemo(
    () => buildHeaderSearchGroups(query, effectiveCatalog),
    [effectiveCatalog, query]
  );
  const items = useMemo(() => flattenGroups(groups), [groups]);
  const contextualSuggestions = useMemo(
    () => contextualFilterSuggestions(query, adapter),
    [adapter, query]
  );
  const selectableResults = useMemo<readonly SearchSelectableResult[]>(
    () => [
      ...items,
      ...contextualSuggestions.map(suggestion => ({
        id: `current-view:${suggestion.field}:${suggestion.value}`,
      })),
    ],
    [contextualSuggestions, items]
  );
  const hasQuery = query.trim().length > 0;
  const activeIndex = useMemo(() => {
    if (selectableResults.length === 0) return null;
    const selectedIndex = selectableResults.findIndex(
      result => result.id === selectedResultId
    );
    return selectedIndex === -1 ? 0 : selectedIndex;
  }, [selectableResults, selectedResultId]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    setSelectedResultId(null);
  }, [query]);

  // Result groups can resolve at different times. Keep selection on the same
  // option identity as the list grows, falling back only if that item vanished.
  useEffect(() => {
    setSelectedResultId(currentId => {
      if (selectableResults.length === 0) return null;
      if (currentId && selectableResults.some(item => item.id === currentId)) {
        return currentId;
      }
      return selectableResults[0]?.id ?? null;
    });
  }, [selectableResults]);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (activeIndex === null) return;
      setSelectedResultId(
        selectableResults[
          Math.min(activeIndex + 1, selectableResults.length - 1)
        ]?.id ?? null
      );
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (activeIndex === null) return;
      setSelectedResultId(
        selectableResults[Math.max(activeIndex - 1, 0)]?.id ?? null
      );
      return;
    }
    if (event.key === 'Enter' && activeIndex !== null) {
      event.preventDefault();
      document.getElementById(`${listboxId}-option-${activeIndex}`)?.click();
    }
  }

  function selectResultAtIndex(index: number) {
    setSelectedResultId(selectableResults[index]?.id ?? null);
  }

  function commitContextualSuggestion(suggestion: ContextualSuggestion) {
    if (!adapter) return;
    const matchingPill = adapter.pills.find(
      pill => pill.field === suggestion.field && pill.op === 'is'
    );
    if (matchingPill) {
      adapter.onPillsChange(
        adapter.pills.map(pill =>
          pill.id === matchingPill.id && !pill.values.includes(suggestion.value)
            ? { ...pill, values: [...pill.values, suggestion.value] }
            : pill
        )
      );
    } else {
      adapter.onPillsChange([
        ...adapter.pills,
        {
          id: `header-${adapter.key}-${suggestion.field}-${suggestion.value}`,
          field: suggestion.field,
          op: 'is',
          values: [suggestion.value],
        },
      ]);
    }
    setQuery('');
    inputRef.current?.focus();
  }

  const indexedGroups = groups.map((group, groupIndex) => ({
    group,
    startIndex: groups
      .slice(0, groupIndex)
      .reduce(
        (count, precedingGroup) => count + precedingGroup.items.length,
        0
      ),
  }));

  return (
    <div className='relative flex h-full w-full min-w-0 items-center text-app text-primary-token'>
      {/* One field frame around the icon, the text control and the actions, so
          keyboard focus rings the whole field and follows its pill radius. */}
      <CompositeField
        shape='pill'
        size='sm'
        surface='shell'
        className='w-full overflow-hidden'
      >
        <Search
          className='h-3.5 w-3.5 shrink-0 text-quaternary-token'
          strokeWidth={2.25}
          aria-hidden='true'
        />
        <HostDrawnInput
          ref={inputRef}
          type='search'
          role='combobox'
          aria-label='Search Jovie'
          aria-autocomplete='list'
          aria-expanded={hasQuery}
          aria-controls={listboxId}
          aria-activedescendant={
            activeIndex === null
              ? undefined
              : `${listboxId}-option-${activeIndex}`
          }
          data-app-search-field='true'
          value={query}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder='Search threads, entities, and library'
          className='min-w-0 flex-1 [&::-webkit-search-cancel-button]:hidden'
        />
        {onOpenFilters ? (
          <Button
            type='button'
            variant='ghost'
            size='icon'
            onClick={onOpenFilters}
            aria-label='Filter Current View'
            className='h-6 w-6 shrink-0'
          >
            <SlidersHorizontal className='h-3.5 w-3.5' aria-hidden='true' />
          </Button>
        ) : null}
        <Button
          type='button'
          variant='ghost'
          size='icon'
          onClick={onClose}
          aria-label='Close Search'
          className='h-6 w-6 shrink-0'
        >
          <X className='h-3.5 w-3.5' aria-hidden='true' />
        </Button>
      </CompositeField>

      {hasQuery ? (
        <div
          id={listboxId}
          // Only claim `role=\"listbox\"` when at least one `option` is
          // present (axe aria-required-children): the loading / error /
          // no-results states render a single `role=\"status\"` row, and a
          // listbox with zero options (with a non-option status child) is
          // invalid ARIA.
          {...(groups.length > 0 || contextualSuggestions.length > 0
            ? { role: 'listbox', 'aria-label': 'Search Results' }
            : {})}
          className='absolute inset-x-0 top-full z-50 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-subtle bg-surface-0 p-1.5 shadow-popover'
        >
          {indexedGroups.map(({ group, startIndex }) => (
            <fieldset
              key={group.kind}
              aria-label={group.label}
              data-search-result-group={group.kind}
              className='m-0 min-w-0 border-0 p-0'
            >
              <div
                aria-hidden='true'
                className='px-2 pb-1 pt-1.5 text-2xs font-medium text-tertiary-token'
              >
                {group.label}
              </div>
              {group.items.map((item, itemIndex) => {
                const index = startIndex + itemIndex;
                const isSelected = activeIndex === index;
                return (
                  <Link
                    key={item.id}
                    id={`${listboxId}-option-${index}`}
                    href={item.href}
                    role='option'
                    aria-selected={isSelected}
                    data-shell-list-row='true'
                    data-selected={isSelected ? 'true' : undefined}
                    onMouseEnter={() => selectResultAtIndex(index)}
                    onClick={onClose}
                    className={getHeaderSearchResultRowClassName(isSelected)}
                  >
                    <span
                      data-header-search-result-icon='true'
                      className='flex size-7 shrink-0 items-center justify-center text-tertiary-token'
                    >
                      <HeaderSearchResultIcon item={item} />
                    </span>
                    <span className='flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden'>
                      <span className='truncate text-app font-caption text-primary-token'>
                        {item.label}
                      </span>
                      <span className='truncate text-2xs text-tertiary-token'>
                        {item.description}
                      </span>
                    </span>
                  </Link>
                );
              })}
            </fieldset>
          ))}
          {contextualSuggestions.length > 0 ? (
            <fieldset
              aria-label='Current View'
              data-search-result-group='current-view'
              className='m-0 min-w-0 border-0 p-0'
            >
              <div
                aria-hidden='true'
                className='px-2 pb-1 pt-1.5 text-2xs font-medium text-tertiary-token'
              >
                Current view
              </div>
              {contextualSuggestions.map((suggestion, suggestionIndex) => {
                const index = items.length + suggestionIndex;
                const isSelected = activeIndex === index;
                return (
                  <ShellListRowButton
                    key={`${suggestion.field}:${suggestion.value}`}
                    id={`${listboxId}-option-${index}`}
                    type='button'
                    role='option'
                    aria-selected={isSelected}
                    isSelected={isSelected}
                    onMouseEnter={() => selectResultAtIndex(index)}
                    onClick={() => commitContextualSuggestion(suggestion)}
                    className='system-b-table-row-shell flex min-h-10 w-full items-center gap-2 px-2.5 py-1.5 text-left last:border-b-0'
                  >
                    <span className='min-w-0 flex-1 truncate text-app font-caption text-primary-token'>
                      {suggestion.value}
                    </span>
                    <span className='shrink-0 text-2xs text-tertiary-token'>
                      Filter by {FIELD_LABEL[suggestion.field].toLowerCase()}
                    </span>
                  </ShellListRowButton>
                );
              })}
            </fieldset>
          ) : null}
          {groups.length === 0 && contextualSuggestions.length === 0 ? (
            <ShellListRowFrame
              role='status'
              aria-live='polite'
              interaction='none'
              className='system-b-table-row-shell flex min-h-10 items-center px-2.5 py-1.5 text-xs text-tertiary-token'
            >
              {isLoading || remoteSearchPending
                ? 'Searching…'
                : remoteSearchFailed
                  ? 'Search unavailable'
                  : 'No matching results'}
            </ShellListRowFrame>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Shell-owned global search surface. It owns one persistent header position
 * on every route; route adapters remain available as a contextual filter mode.
 */
export function HeaderSearchSurface({
  adapter = null,
  catalog = EMPTY_CATALOG,
  isLoading = false,
  searchLibraryAssets,
  remoteSearchScopeKey,
  isOpen,
  onOpen,
  onClose,
  className,
}: HeaderSearchSurfaceProps) {
  const [showFilters, setShowFilters] = useState(false);
  const adapterKey = adapter?.key;

  useEffect(() => {
    setShowFilters(false);
  }, [adapterKey, isOpen]);

  if (!isOpen) {
    return (
      <PlainButton
        type='button'
        data-app-search-trigger='true'
        onClick={onOpen}
        className={cn(
          headerSearchSurfaceChrome,
          headerSearchSurfaceWidth,
          'inline-flex h-7 min-h-7 min-w-0 items-center justify-start gap-1.5 px-2.5 text-left text-xs text-secondary-token transition-[background-color,border-color,color,box-shadow] duration-subtle ease-subtle hover:border-default hover:bg-surface-1 hover:text-primary-token focus-visible:ring-inset focus-ring-themed',
          className
        )}
        aria-label='Search'
      >
        <Search className='h-3.5 w-3.5' aria-hidden='true' />
        <span className='hidden sm:inline'>Search</span>
        <kbd className='hidden text-2xs text-tertiary-token sm:inline'>/</kbd>
      </PlainButton>
    );
  }

  return (
    // Positioning only: the field frame (fill, border, radius-following focus
    // ring) is the one CompositeField inside the active search mode.
    <div
      className={cn(
        headerSearchSurfaceWidth,
        'relative flex h-7 min-h-7 min-w-0 items-center justify-start text-left',
        className
      )}
    >
      {showFilters && adapter ? (
        <PillSearch
          active
          pills={adapter.pills}
          onPillsChange={adapter.onPillsChange}
          artistOptions={adapter.artistOptions}
          titleOptions={adapter.titleOptions}
          albumOptions={adapter.albumOptions}
          statusOptions={adapter.statusOptions}
          approvalOptions={adapter.approvalOptions}
          hasOptions={adapter.hasOptions}
          ariaLabel={adapter.ariaLabel ?? `Filter ${adapter.triggerLabel}`}
          placeholder={adapter.placeholder ?? 'Type to filter'}
          allowedFields={adapter.allowedFields}
          surface='shell'
          onClose={onClose}
        />
      ) : (
        <HeaderGlobalSearch
          catalog={catalog}
          adapter={adapter}
          isLoading={isLoading}
          searchLibraryAssets={searchLibraryAssets}
          remoteSearchScopeKey={remoteSearchScopeKey}
          onClose={onClose}
          onOpenFilters={adapter ? () => setShowFilters(true) : undefined}
        />
      )}
    </div>
  );
}

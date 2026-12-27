'use client';

import { Button, IconButton, PlainButton } from '@jovie/ui';
import { Ellipsis, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { TableActionMenu } from '@/components/atoms/table-action-menu';
import { useClipboard } from '@/hooks/useClipboard';
import { getTimeRangeLabel } from '@/lib/analytics/time-range';
import { DrawerTabs } from './DrawerTabs';
import { EntityRailActivityFeed } from './EntityRailActivityFeed';
import type {
  EntityRailEntityConfig,
  EntityRailEntityType,
  EntityRailTab,
  RailSection,
} from './entityRailDefinition';
import { findAction, RAIL_WIDTH } from './entityRailDefinition';
import { commonDropdownItemsToTableActionMenuItems } from './menu-items';
import { ListRow, Primary, RailMedia } from './RailLinks';
import { RailProperty } from './RailProperty';
import { RightDrawer } from './RightDrawer';
import { railSaveFeedback } from './railSaveFeedback';

export interface EntityRailProps {
  readonly entityType: EntityRailEntityType;
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly itemId?: string;
  readonly id?: string;
  readonly presentation?: 'push' | 'overlay';
  readonly requestedTab?: string;
  readonly data: EntityRailEntityConfig | null;
  readonly onBack?: () => void;
  readonly saveState?:
    | 'saving'
    | { status: 'failure' | 'conflict'; retry: () => void };
  readonly state?: 'loading' | 'locked' | 'unshared' | { retry: () => void };
  readonly 'data-testid'?: string;
}

function visible(section: RailSection) {
  if ('audio' in section) return Boolean(section.audio);
  if ('entries' in section) return section.entries.length > 0;
  if ('counts' in section) return section.counts.length > 0;
  switch (section.kind) {
    case 'properties':
      return section.items.some(hasValue);
    case 'custom':
      return Boolean(section.content);
    case 'text':
      return !('text' in section) || Boolean(section.text.trim());
    default:
      return section.items.length > 0;
  }
}
function hasValue({
  value,
  editor,
}: import('./entityRailDefinition').EntityRailProperty) {
  return Boolean(editor) || (value != null && String(value).trim() !== '');
}
function Section({ section }: { section: RailSection }) {
  const { copy } = useClipboard();
  if ('audio' in section || 'entries' in section || 'counts' in section)
    return <RailMedia section={section} />;
  switch (section.kind) {
    case 'properties':
      return section.items
        .filter(hasValue)
        .map(item => <RailProperty key={item.label} property={item} />);
    case 'custom':
      return section.content;
    case 'rows':
    case 'media':
      return section.items.map(row => <ListRow key={row.url} row={row} />);
    case 'activity':
    case 'comments':
      return <EntityRailActivityFeed items={section.items} />;
    case 'text':
      if ('retry' in section)
        return (
          <div
            role='alert'
            className='flex justify-between text-secondary-token'
          >
            They didn’t load
            <PlainButton type='button' onClick={section.retry}>
              Try Again
            </PlainButton>
          </div>
        );
      if ('copyLink' in section)
        return (
          <div className='flex justify-between'>
            Shows once people visit
            <PlainButton
              type='button'
              onClick={() => void copy(section.copyLink)}
            >
              Copy Link
            </PlainButton>
          </div>
        );
      return <p className='whitespace-pre-wrap'>{section.text}</p>;
  }
}
function RailStatus({ state }: { state: EntityRailProps['state'] }) {
  if (state === 'loading')
    return (
      <div
        role='status'
        aria-label='Loading'
        className='space-y-4 motion-safe:animate-pulse'
      >
        <div className='h-9 rounded-full bg-surface-2' />
        <div className='entity-rail-row rounded-lg bg-surface-2' />
      </div>
    );
  if (typeof state === 'object')
    return (
      <div role='alert'>
        Unable to load details.{' '}
        <PlainButton type='button' onClick={state.retry}>
          Try Again
        </PlainButton>
      </div>
    );
  return (
    <p role='status' className='tabular-nums'>
      {state === 'locked'
        ? 'Locked on your plan'
        : state === 'unshared'
          ? 'Not shared by this fan'
          : 'Select a row to view details.'}
    </p>
  );
}

export function EntityRail({
  saveState,
  onBack,
  entityType,
  id,
  presentation,
  isOpen,
  onClose,
  data,
  state,
  itemId,
  requestedTab,
  'data-testid': testId,
}: EntityRailProps) {
  const [tab, setTab] = useState('');
  useEffect(() => {
    if (requestedTab) setTab(requestedTab);
  }, [requestedTab]);
  const opener = useRef<HTMLElement | null>(null);
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    function remember() {
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        active !== document.body &&
        !rail.current?.contains(active) &&
        !active.closest('[role=menu], [role=dialog]')
      )
        opener.current = active;
    }
    remember();
    document.addEventListener('focusin', remember);
    return () => document.removeEventListener('focusin', remember);
  }, [isOpen]);
  function close() {
    onClose();
    opener.current?.focus({ preventScroll: true });
  }
  const model = state ? null : data;
  const identity = model?.identity;
  const actions = model?.actions;
  const next = findAction(actions, model?.nextStep);
  const primary = model?.primary;
  const loading = state === 'loading';
  const keyValues = model?.keyValues?.filter(k =>
    typeof k?.value === 'number' ? Number.isFinite(k.value) : k?.value?.trim()
  );
  const reserved = new Set([
    identity?.title,
    identity?.who,
    identity?.facts,
    ...(keyValues ?? []).flatMap(k =>
      typeof k?.value === 'string' ? [k.value] : []
    ),
  ]);
  const tabs =
    model?.tabs
      ?.map(t => {
        if (!t || t.id !== 'details') return t;
        const sections = t.sections.map(section =>
          section.kind === 'properties'
            ? {
                ...section,
                items: section.items.filter(
                  item =>
                    Boolean(item.editor) ||
                    (!reserved.has(String(item.value)) &&
                      !keyValues?.some(
                        k =>
                          k?.label === item.label &&
                          String(k.value) === String(item.value)
                      ))
                ),
              }
            : section
        );
        if (primary?.kind === 'link' && primary.url) {
          const change = primary.changeVisibility;
          sections.unshift({
            kind: 'properties',
            items: [
              {
                label: 'Visibility',
                value: primary.visibility,
                editor: change
                  ? {
                      kind: 'choice',
                      options: [
                        { value: 'Public', label: 'Public' },
                        { value: 'Private', label: 'Private' },
                      ],
                      save: value =>
                        change(value === 'Public' ? 'Public' : 'Private'),
                    }
                  : undefined,
              },
            ],
          });
        }
        return { ...t, sections };
      })
      ?.filter((t): t is EntityRailTab =>
        Boolean(
          t &&
            (t.sections.some(visible) ||
              (t.id === 'links' && next?.type === 'action'))
        )
      ) ?? [];
  const active = tabs.find(t => t.id === tab) ?? tabs[0];

  if (model?.opensAs === 'page') return null;
  return (
    <RightDrawer
      width={RAIL_WIDTH}
      id={id}
      presentation={presentation}
      isOpen={isOpen}
      ariaLabel={identity?.title ?? 'Details'}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          close();
        }
      }}
      contextMenuItems={actions}
      data-testid={testId}
    >
      <div
        data-right-rail-workspace
        data-surface-variant='flat'
        ref={rail}
        className='group/rail flex h-full min-h-0 flex-col overflow-hidden p-5 entity-rail-inset text-xs text-primary-token'
      >
        <header className='entity-rail-identity flex h-14 shrink-0 items-start gap-3'>
          {loading && (
            <div className='h-full w-3/4 rounded-lg bg-surface-2 motion-safe:animate-pulse' />
          )}
          {identity?.picture && (
            <div
              className={`grid size-14 shrink-0 place-items-center overflow-hidden [&>*]:size-full ${entityType === 'fan' || entityType === 'visitor' || entityType === 'contact' || entityType === 'artist-profile' ? 'rounded-full' : 'entity-rail-picture'}`}
            >
              {identity.picture}
            </div>
          )}
          <div className='min-w-0 flex-1'>
            {identity && (
              <>
                <h2
                  data-testid='entity-header-title'
                  title={identity.title}
                  className='truncate entity-rail-title font-semibold leading-5'
                >
                  {identity.title}
                </h2>
                {identity.who && (
                  <p
                    title={identity.who}
                    data-testid='entity-header-details-row'
                    className='truncate entity-rail-caption text-secondary-token'
                  >
                    {identity.who}
                  </p>
                )}
                {identity.facts && (
                  <p
                    title={identity.facts}
                    className='truncate entity-rail-caption text-tertiary-token'
                  >
                    {identity.facts}
                  </p>
                )}
              </>
            )}
          </div>
          <div className='flex shrink-0'>
            {actions?.length ? (
              <div className='[@media(hover:hover)]:opacity-0 group-hover/rail:opacity-100 group-focus-within/rail:opacity-100 '>
                <TableActionMenu
                  trigger='custom'
                  align='end'
                  items={commonDropdownItemsToTableActionMenuItems(actions)}
                  searchable={entityType === 'work'}
                  searchMode='recursive'
                  searchPlaceholder='Search actions'
                >
                  <IconButton
                    size='sm'
                    variant='ghost'
                    aria-label='More Actions'
                  >
                    <Ellipsis />
                  </IconButton>
                </TableActionMenu>
              </div>
            ) : null}
            <IconButton
              size='sm'
              variant='ghost'
              aria-label='Close'
              data-testid='drawer-header-close'
              data-drawer-initial-focus
              onClick={close}
            >
              <X />
            </IconButton>
          </div>
        </header>
        <dl
          data-testid='entity-rail-key-values'
          data-slot='key-values'
          className='mb-5 grid h-12 shrink-0 grid-flow-col auto-cols-fr'
        >
          {loading
            ? [1, 2, 3].map(i => (
                <div
                  key={i}
                  className='rounded-lg bg-surface-2 motion-safe:animate-pulse'
                />
              ))
            : keyValues?.map(
                k =>
                  k && (
                    <div
                      key={k.label}
                      className='flex min-w-0 flex-col-reverse gap-1 text-center'
                    >
                      <dt className='truncate entity-rail-label entity-rail-caption text-tertiary-token'>
                        {k.label}
                        {entityType === 'artist-profile' && (
                          <span className='sr-only'>
                            {' '}
                            · {getTimeRangeLabel('30d', 'description')}
                          </span>
                        )}
                      </dt>
                      <dd
                        data-testid='key-value'
                        title={
                          entityType === 'artist-profile'
                            ? k.label +
                              ' · ' +
                              getTimeRangeLabel('30d', 'description')
                            : String(k.value)
                        }
                        className='truncate entity-rail-number font-semibold  tabular-nums'
                      >
                        {typeof k.value === 'number'
                          ? k.value.toLocaleString('en-US', {
                              notation: 'compact',
                              maximumFractionDigits: 1,
                            })
                          : k.value}
                      </dd>
                    </div>
                  )
              )}
        </dl>
        <div className='mb-4 h-9 shrink-0'>
          {loading ? (
            <div className='h-full rounded-full bg-surface-2 motion-safe:animate-pulse' />
          ) : (
            primary && <Primary primary={primary} />
          )}
        </div>
        <div data-slot='rail-main' className='flex min-h-0 flex-1 flex-col'>
          {!model ? (
            <RailStatus state={state} />
          ) : (
            <>
              {tabs.length > 1 && active && (
                <DrawerTabs
                  ariaLabel='Details tabs'
                  value={active.id}
                  options={tabs.map(t => ({ value: t.id, label: t.label }))}
                  onValueChange={setTab}
                />
              )}
              <div
                key={itemId ?? identity?.title}
                className='min-h-0 flex-1 overflow-y-auto overscroll-contain'
                onScroll={event => {
                  const el = event.currentTarget;
                  if (el.scrollHeight - el.clientHeight - el.scrollTop < 80)
                    for (const section of active?.sections ?? [])
                      if ('loadMore' in section) section.loadMore?.();
                }}
              >
                {onBack && (
                  <PlainButton type='button' className='h-8' onClick={onBack}>
                    Back
                  </PlainButton>
                )}
                {tabs.map(t => (
                  <div
                    role={tabs.length > 1 ? 'tabpanel' : undefined}
                    {...(tabs.length > 1 ? { 'aria-label': t.label } : {})}
                    key={t.id}
                    hidden={active !== t}
                    className={tabs.length > 1 ? 'pt-4' : undefined}
                  >
                    {t.sections
                      .filter(
                        section =>
                          visible(section) &&
                          (active === t || section.kind === 'properties')
                      )
                      .map((section, index) => (
                        <section key={section.label ?? section.kind + index}>
                          {section.label && (
                            <h3 className='mb-2 font-medium text-balance'>
                              {section.label}
                            </h3>
                          )}
                          <Section section={section} />
                        </section>
                      ))}
                  </div>
                ))}
              </div>
              {saveState === 'saving' && <span role='status'>Saving…</span>}
              {typeof saveState === 'object' && (
                <div role='alert' className='flex justify-between gap-2'>
                  <span>{railSaveFeedback[saveState.status].message}</span>
                  <PlainButton type='button' onClick={saveState.retry}>
                    {railSaveFeedback[saveState.status].retry}
                  </PlainButton>
                </div>
              )}
              {!saveState &&
                next?.type === 'action' &&
                (next.id !== 'add-link' || active?.id === 'links') && (
                  <Button
                    size='sm'
                    className='self-end'
                    disabled={next.disabled || next.loading}
                    onClick={next.onClick}
                  >
                    {next.label}
                  </Button>
                )}
            </>
          )}
        </div>
      </div>
    </RightDrawer>
  );
}

'use client';

import { useId, useState } from 'react';
import type { PickerItem } from '@/components/jovie/components/picker-rows';
import { CmdKSearchField } from '@/components/organisms/CmdKMainPlaneSearchInput';
import {
  applyPaletteDefaultLimits,
  buildRegistrySections,
  flattenSections,
  hasHiddenPaletteDefaults,
  PaletteList,
} from '@/components/organisms/SharedCommandPalette';
import {
  commandsForSurface,
  type NavCommand,
  type SkillCommand,
} from '@/lib/commands/registry';

function committedCommandId(item: PickerItem | undefined): string | null {
  if (!item) return null;
  if (item.kind === 'entity') return item.entity.id;
  if (item.kind === 'nav') return item.nav.id;
  if (item.kind === 'skill') return item.skill.id;
  return null;
}

/**
 * Live cmdk surface: the shipped search field and palette list, fed by the
 * workspace command registry. Flag-gated rows stay hidden. Enter records the
 * selected command instead of leaving the page.
 */
export function CommandPaletteSurface({
  initialQuery = '',
}: Readonly<{ initialQuery?: string }> = {}) {
  const listId = useId();
  const descriptionId = useId();
  const [query, setQuery] = useState(initialQuery);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [committedId, setCommittedId] = useState<string | null>(null);

  const commands = commandsForSurface('cmdk', {
    youtubeWorkspaceNav: false,
    jovieWorkNav: false,
  });
  const skills = commands.filter(
    (command): command is SkillCommand => command.kind === 'skill'
  );
  const navs = commands.filter(
    (command): command is NavCommand => command.kind === 'nav'
  );
  const term = query.trim().toLowerCase();
  const releases =
    term && 'night ferry ivo lindqvist'.includes(term)
      ? [
          {
            kind: 'release' as const,
            id: 'night-ferry',
            label: 'Night Ferry',
            thumbnail:
              '/img/demo-artists/ivo-lindqvist/covers/purple/night-ferry.webp',
            meta: { kind: 'release' as const, subtitle: 'Ivo Lindqvist' },
          },
        ]
      : [];
  const registrySections = buildRegistrySections(
    query,
    skills,
    navs,
    releases,
    []
  );
  const sections = applyPaletteDefaultLimits(query, registrySections);
  const items = flattenSections(sections);
  const hiddenDefaults = hasHiddenPaletteDefaults(query, registrySections);
  const activeIndex =
    items.length === 0 ? -1 : Math.min(selectedIndex, items.length - 1);
  const activeRowId = activeIndex >= 0 ? `${listId}-row-${activeIndex}` : null;

  function commitAt(index: number) {
    const id = committedCommandId(items[index]);
    if (id) setCommittedId(id);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) {
      return;
    }
    if (
      (event.metaKey || event.ctrlKey) &&
      !(event.metaKey && event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey &&
      (event.key === '1' || event.key === '2' || event.key === '3')
    ) {
      const nextIndex = Number(event.key) - 1;
      if (nextIndex < items.length) {
        event.preventDefault();
        // Match CmdKPalette: indexed shortcuts select; Enter commits.
        setSelectedIndex(nextIndex);
      }
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedIndex(previous =>
        items.length === 0 ? 0 : Math.min(previous + 1, items.length - 1)
      );
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedIndex(previous => Math.max(previous - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (activeIndex >= 0) commitAt(activeIndex);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setQuery('');
      setSelectedIndex(0);
    }
  }

  return (
    <div
      className='flex h-96 flex-col'
      data-committed-command={committedId ?? ''}
      data-surface='cmdk'
      data-testid={initialQuery ? undefined : 'shared-command-palette'}
    >
      <div className='flex h-11 shrink-0 items-center border-b border-subtle px-3'>
        <CmdKSearchField
          aria-activedescendant={activeRowId ?? undefined}
          aria-controls={listId}
          aria-describedby={descriptionId}
          aria-expanded
          id={`${listId}-input`}
          onKeyDown={event => {
            event.stopPropagation();
            onKeyDown(event.nativeEvent);
          }}
          onChange={event => {
            setQuery(event.target.value);
            setSelectedIndex(0);
          }}
          value={query}
        />
      </div>
      <p className='sr-only' id={descriptionId}>
        When the search is empty, each prioritized group shows up to five items.
        Type to search all matching items.
      </p>
      <div
        aria-label='Command Palette Results'
        className='min-h-0 flex-1 overflow-y-auto pb-2 pt-1'
        id={listId}
        role='listbox'
      >
        <PaletteList
          commitIndex={commitAt}
          emptyHint='No matches.'
          listId={listId}
          sections={sections}
          selectedIndex={activeIndex}
          setSelectedIndex={setSelectedIndex}
          showIndexedShortcuts
          variant='cmdk'
        />
      </div>
      {hiddenDefaults ? (
        <p className='shrink-0 border-t border-subtle px-3 py-2 text-2xs text-tertiary-token'>
          Showing top five per group. Type to search all results.
        </p>
      ) : null}
    </div>
  );
}

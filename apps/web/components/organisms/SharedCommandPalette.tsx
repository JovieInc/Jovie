'use client';
// @coverage-via apps/web/tests/unit/commands/SharedCommandPalette.test.tsx

/**
 * SharedCommandPalette — primitives shared by the chat slash picker and the
 * global cmd+k palette.
 *
 * Surfaces:
 *   - `chat-slash` (presentation: 'inline'): rendered inside the composer
 *     surface; reads picker state from the parent (the composer owns the
 *     textarea + caret). Use {@link InlinePalette}.
 *   - `cmdk` (presentation: 'modal'): rendered as a Radix Dialog in
 *     `CmdKPalette` (sibling file). Owns its own input + selection state.
 *
 * Both surfaces render the same rich rows (`picker-rows.tsx`) and share the
 * same arrow/Enter/Escape keyboard model. This file owns the section data
 * shape, the section list renderer, and the inline body. The modal surface
 * lives in `CmdKPalette.tsx` so each file stays under the LOC budget.
 */

import { type ReactNode, useCallback, useEffect, useId, useMemo } from 'react';
import { type EntityRef } from '@/lib/commands/entities';
import { DEFAULT_PALETTE_SECTION_LIMIT } from '@/lib/commands/palette-ranking';
import { type NavCommand, type SkillCommand } from '@/lib/commands/registry';
import { cn } from '@/lib/utils';
import {
  type PickerItem,
  PickerRow,
  pickerItemKey,
  RowBody,
  RowVisual,
} from '../jovie/components/picker-rows';
import { ShellListRowFrame } from './table/atoms/ShellListRowFrame';

export interface PaletteSection {
  readonly id: string;
  readonly label: string;
  readonly items: readonly PickerItem[];
  /** Empty-query cap. A non-empty query always searches the complete section. */
  readonly defaultItemLimit?: number;
}

export { DEFAULT_PALETTE_SECTION_LIMIT } from '@/lib/commands/palette-ranking';

export function fuzzyMatch(haystack: string, needle: string): boolean {
  if (!needle) return true;
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

export function flattenSections(
  sections: readonly PaletteSection[]
): PickerItem[] {
  const out: PickerItem[] = [];
  for (const section of sections) out.push(...section.items);
  return out;
}

export function applyPaletteDefaultLimits(
  query: string,
  sections: readonly PaletteSection[]
): PaletteSection[] {
  if (query.trim()) return [...sections];
  return sections.map(section => {
    if (section.defaultItemLimit === undefined) return section;
    return {
      ...section,
      items: section.items.slice(0, section.defaultItemLimit),
    };
  });
}

export function hasHiddenPaletteDefaults(
  query: string,
  sections: readonly PaletteSection[]
): boolean {
  if (query.trim()) return false;
  return sections.some(
    section =>
      section.defaultItemLimit !== undefined &&
      section.items.length > section.defaultItemLimit
  );
}

export function buildRegistrySections(
  query: string,
  skills: readonly SkillCommand[],
  navs: readonly NavCommand[],
  releases: readonly EntityRef[],
  artists: readonly EntityRef[]
): PaletteSection[] {
  const normalizedQuery = query.trim();
  const sections: PaletteSection[] = [];
  const matchedNavs = navs.filter(n => {
    const haystack = [n.label, n.description, ...(n.searchKeywords ?? [])].join(
      ' '
    );
    return fuzzyMatch(haystack, normalizedQuery);
  });
  if (matchedNavs.length > 0) {
    sections.push({
      id: 'nav',
      label: 'Go To',
      items: matchedNavs.map(nav => ({ kind: 'nav' as const, nav })),
      // Registry order is an explicit, reviewable product priority.
      defaultItemLimit: DEFAULT_PALETTE_SECTION_LIMIT,
    });
  }
  const matchedSkills = skills.filter(s =>
    fuzzyMatch(`${s.label} ${s.description}`, normalizedQuery)
  );
  if (matchedSkills.length > 0) {
    sections.push({
      id: 'skills',
      label: 'Skills',
      items: matchedSkills.map(skill => ({ kind: 'skill' as const, skill })),
      // Registry order is an explicit, reviewable product priority.
      defaultItemLimit: DEFAULT_PALETTE_SECTION_LIMIT,
    });
  }
  // Release rows have already been matched against both title and artist in
  // useCmdkData. Do not narrow them a second time using only the display title.
  if (releases.length > 0) {
    sections.push({
      id: 'releases',
      label: 'Releases',
      items: releases.map(entity => ({ kind: 'entity' as const, entity })),
      defaultItemLimit: DEFAULT_PALETTE_SECTION_LIMIT,
    });
  }
  if (artists.length > 0) {
    sections.push({
      id: 'artists',
      label: 'Artists',
      items: artists
        .slice(0, 6)
        .map(entity => ({ kind: 'entity' as const, entity })),
    });
  }
  return sections;
}

/**
 * Filter caller-provided "additional" sections by the active query so the
 * search input still narrows them. Empty query passes all items through.
 */
export function filterAdditionalSections(
  query: string,
  additional: readonly PaletteSection[] | undefined
): PaletteSection[] {
  if (!additional || additional.length === 0) return [];
  const lower = query.trim().toLowerCase();
  if (!lower) return [...additional];
  return additional
    .map(section => ({
      ...section,
      items: section.items.filter(item => {
        if (item.kind === 'skill') {
          return fuzzyMatch(
            `${item.skill.label} ${item.skill.description}`,
            lower
          );
        }
        if (item.kind === 'action')
          return fuzzyMatch(
            `${item.action.label} ${item.action.description}`,
            lower
          );
        if (item.kind === 'nav') {
          return fuzzyMatch(
            [
              item.nav.label,
              item.nav.description,
              ...(item.nav.searchKeywords ?? []),
            ].join(' '),
            lower
          );
        }
        if (item.kind === 'prompt')
          return fuzzyMatch(
            `${item.prompt.label} ${item.prompt.description}`,
            lower
          );
        return fuzzyMatch(
          `${item.entity.label} ${item.entity.meta?.subtitle ?? ''}`,
          lower
        );
      }),
    }))
    .filter(section => section.items.length > 0);
}

interface PaletteListProps {
  readonly sections: readonly PaletteSection[];
  readonly selectedIndex: number;
  readonly setSelectedIndex: (idx: number) => void;
  readonly commitIndex: (idx: number) => void;
  readonly emptyHint: ReactNode;
  /** When supplied, rows render with `id={listId}-row-{idx}` for aria-activedescendant. */
  readonly listId?: string;
  readonly variant?: 'inline' | 'cmdk';
  readonly showIndexedShortcuts?: boolean;
}

const CMD_KEY_LABEL = String.fromCodePoint(0x2318);

interface CmdKPaletteRowProps {
  readonly item: PickerItem;
  readonly index: number;
  readonly isActive: boolean;
  readonly onMouseEnter: (index: number) => void;
  readonly onCommit: (index: number) => void;
  readonly rowId?: string;
  readonly shortcutLabel?: string;
}

function CmdKPaletteRow({
  item,
  index,
  isActive,
  onMouseEnter,
  onCommit,
  rowId,
  shortcutLabel,
}: CmdKPaletteRowProps) {
  return (
    <ShellListRowFrame
      role='option'
      id={rowId}
      tabIndex={-1}
      aria-selected={isActive ? 'true' : 'false'}
      aria-current={isActive ? 'true' : undefined}
      data-selected={isActive ? 'true' : undefined}
      data-cmdk-item=''
      onMouseEnter={() => onMouseEnter(index)}
      onMouseDown={e => {
        e.preventDefault();
        onCommit(index);
      }}
      chrome='shell'
      density='dense'
      isSelected={isActive}
      interactive
      className='flex h-auto min-h-8 w-full items-center gap-2 overflow-hidden px-3 py-1 text-left sm:h-8 sm:py-0'
    >
      <RowVisual item={item} variant='dense' />
      <RowBody item={item} variant='dense' />
      {shortcutLabel ? (
        <span className='ml-auto flex min-w-9 shrink-0 justify-end tabular-nums text-2xs font-medium text-quaternary-token'>
          {shortcutLabel}
        </span>
      ) : null}
    </ShellListRowFrame>
  );
}

export function PaletteList({
  sections,
  selectedIndex,
  setSelectedIndex,
  commitIndex,
  emptyHint,
  listId,
  variant = 'inline',
  showIndexedShortcuts = false,
}: PaletteListProps) {
  if (sections.length === 0) {
    if (emptyHint == null) return null;
    return (
      <div
        role='option'
        tabIndex={-1}
        aria-selected='false'
        aria-disabled='true'
        className='px-3 py-6 text-center text-xs text-tertiary-token'
      >
        {emptyHint}
      </div>
    );
  }
  // Compute the running flat-index offset for each section ahead of render
  // (no in-render mutation — keeps react-hooks/immutability happy and lets
  // the section map stay a pure projection).
  const sectionStarts: number[] = [];
  let runningStart = 0;
  for (const section of sections) {
    sectionStarts.push(runningStart);
    runningStart += section.items.length;
  }
  return (
    <>
      {sections.map((section, sectionIdx) => {
        const start = sectionStarts[sectionIdx] ?? 0;
        return (
          <div
            key={section.id}
            data-palette-section={section.id}
            className={cn(
              variant === 'cmdk' &&
                sectionIdx > 0 &&
                'mt-2 border-t border-[color-mix(in_oklab,var(--app-shell-frame-seam)_72%,transparent)] pt-1'
            )}
          >
            <div
              className={cn(
                variant === 'cmdk'
                  ? 'px-3 pb-1 pt-2 text-2xs font-medium text-quaternary-token'
                  : 'px-3 pb-1 pt-3 text-3xs font-semibold text-tertiary-token'
              )}
            >
              {section.label}
            </div>
            {section.items.map((item, localIdx) => {
              const flatIdx = start + localIdx;
              const shortcutLabel =
                item.kind === 'nav' && item.nav.shortcutLabel
                  ? item.nav.shortcutLabel
                  : showIndexedShortcuts && flatIdx < 3
                    ? `${CMD_KEY_LABEL}${flatIdx + 1}`
                    : undefined;
              if (variant === 'cmdk') {
                return (
                  <CmdKPaletteRow
                    key={pickerItemKey(item)}
                    item={item}
                    index={flatIdx}
                    isActive={flatIdx === selectedIndex}
                    onMouseEnter={setSelectedIndex}
                    onCommit={commitIndex}
                    rowId={listId ? `${listId}-row-${flatIdx}` : undefined}
                    shortcutLabel={shortcutLabel}
                  />
                );
              }
              return (
                <PickerRow
                  key={pickerItemKey(item)}
                  item={item}
                  index={flatIdx}
                  isActive={flatIdx === selectedIndex}
                  onMouseEnter={setSelectedIndex}
                  onCommit={commitIndex}
                  rowId={listId ? `${listId}-row-${flatIdx}` : undefined}
                />
              );
            })}
          </div>
        );
      })}
    </>
  );
}

interface InlinePaletteProps {
  readonly sections: readonly PaletteSection[];
  readonly selectedIndex: number;
  readonly setSelectedIndex: (idx: number) => void;
  readonly onCommit: (item: PickerItem) => void;
  readonly variant: 'inline' | 'rail';
  readonly header?: ReactNode;
  readonly emptyHint?: ReactNode;
  /**
   * Optional listbox id. When supplied, the palette body becomes a real
   * `role='listbox'` with this id so a parent textarea can wire
   * `aria-controls` + `aria-activedescendant` for combobox semantics.
   */
  readonly listIdProp?: string;
  /**
   * Notifies the parent when the active row id changes so it can mirror it
   * onto the textarea's `aria-activedescendant`.
   */
  readonly onActiveRowChange?: (id: string | null) => void;
}

/**
 * Inline (chat-slash) palette body. The composer owns picker state — this
 * just renders sections + delegates commit. Used by SlashCommandMenu's thin
 * adapter shell.
 */
export function InlinePalette({
  sections,
  selectedIndex,
  setSelectedIndex,
  onCommit,
  variant,
  header,
  emptyHint = 'No matches',
  listIdProp,
  onActiveRowChange,
}: InlinePaletteProps) {
  const flat = useMemo(() => flattenSections(sections), [sections]);
  const commitIndex = useCallback(
    (idx: number) => {
      const item = flat[idx];
      if (item) onCommit(item);
    },
    [flat, onCommit]
  );

  // Stable listbox id — parent textarea wires `aria-controls` to this. Falls
  // back to a generated id when the parent doesn't supply one so the listbox
  // role + ids are always consistent.
  const generatedListId = useId();
  const listId = listIdProp ?? generatedListId;

  // Clamped active index — drives the row highlight, the
  // aria-activedescendant id, and the Enter commit. Single source of truth
  // so list shrink can't leave aria-activedescendant pointing past the end.
  const activeIndex = useMemo<number | null>(() => {
    if (flat.length === 0) return null;
    return Math.max(0, Math.min(flat.length - 1, selectedIndex));
  }, [flat.length, selectedIndex]);

  const activeRowId = useMemo(
    () => (activeIndex === null ? null : `${listId}-row-${activeIndex}`),
    [activeIndex, listId]
  );

  useEffect(() => {
    onActiveRowChange?.(activeRowId);
    return () => onActiveRowChange?.(null);
  }, [activeRowId, onActiveRowChange]);

  return (
    <div
      className={cn(
        'flex flex-col',
        variant === 'rail'
          ? 'h-full min-h-0'
          : 'max-h-[min(320px,calc(100vh-14rem))]'
      )}
      data-testid='shared-command-palette'
      data-surface='chat-slash'
    >
      {header}
      <div
        id={listId}
        role='listbox'
        aria-label='Slash Command Suggestions'
        className={cn(
          'min-h-0 flex-1 overflow-y-auto p-1',
          variant === 'inline' && 'max-h-65'
        )}
      >
        <PaletteList
          sections={sections}
          selectedIndex={selectedIndex}
          setSelectedIndex={setSelectedIndex}
          commitIndex={commitIndex}
          emptyHint={emptyHint}
          listId={listId}
        />
      </div>
    </div>
  );
}

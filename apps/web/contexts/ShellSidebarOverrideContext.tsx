'use client';

import {
  createContext,
  type Dispatch,
  type KeyboardEvent,
  type ReactNode,
  type SetStateAction,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { SidebarContext } from '@/components/shell/SidebarContext';
import { getSidebarNavRowClassName } from '@/components/shell/SidebarNavItem';

/** The one inline filter row a contextual index shows across the sidebar. */
export interface ShellContextualSearch {
  readonly label: string;
  readonly placeholder?: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}

export interface ShellSidebarOverride {
  readonly key: string;
  readonly backHref?: string;
  readonly backLabel?: string;
  readonly content: ReactNode;
  /**
   * `replace` (default) swaps the whole sidebar for a route sidebar with Back.
   * `contextual` keeps the global icon column and the sidebar's footprint and
   * puts `content` in the label area under one full-width `search` row.
   */
  readonly layout?: 'replace' | 'contextual';
  readonly search?: ShellContextualSearch;
}

type ShellSidebarOverrideDispatch = Dispatch<
  SetStateAction<ShellSidebarOverride | null>
>;

const ShellSidebarOverrideStateContext = createContext<
  ShellSidebarOverride | null | undefined
>(undefined);

const ShellSidebarOverrideDispatchContext = createContext<
  ShellSidebarOverrideDispatch | undefined
>(undefined);

export function ShellSidebarOverrideProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  const [override, setOverride] = useState<ShellSidebarOverride | null>(null);

  return (
    <ShellSidebarOverrideDispatchContext.Provider value={setOverride}>
      <ShellSidebarOverrideStateContext.Provider value={override}>
        {children}
      </ShellSidebarOverrideStateContext.Provider>
    </ShellSidebarOverrideDispatchContext.Provider>
  );
}

/** The route sidebar that replaces the shell's own (layout `replace`). */
export function useShellSidebarOverride(): ShellSidebarOverride | null {
  const override = useContext(ShellSidebarOverrideStateContext) ?? null;
  return override?.layout === 'contextual' ? null : override;
}

/** The contextual index a page put inside the shell's sidebar, if any. */
export function useShellContextualIndex(): ShellSidebarOverride | null {
  const override = useContext(ShellSidebarOverrideStateContext) ?? null;
  return override?.layout === 'contextual' ? override : null;
}

/** True when a shell is mounted that can show a sidebar override. */
export function useHasShellSidebarOverrideHost(): boolean {
  return useContext(ShellSidebarOverrideDispatchContext) !== undefined;
}

export function useRegisterShellSidebarOverride(
  override: ShellSidebarOverride | null
): void {
  const setOverride = useContext(ShellSidebarOverrideDispatchContext);
  const overrideKey = override?.key ?? null;

  const stableOverride = useMemo(() => override, [override]);

  useEffect(() => {
    if (!setOverride || !stableOverride) return undefined;

    setOverride(stableOverride);

    return () => {
      setOverride(current =>
        current?.key && current.key === overrideKey ? null : current
      );
    };
  }, [overrideKey, setOverride, stableOverride]);
}

/** Keep a single owner for the list. Closed and mobile shells need local controls. */
export function usePageViewIndex<T extends string>({
  page,
  views,
  selected,
  onSelect,
  filter,
  suggestions,
  enabled = true,
}: {
  readonly page: 'Work' | 'Calendar';
  readonly views: readonly { id: T; label: string; count?: number }[];
  readonly selected: T;
  readonly onSelect: (id: T) => void;
  readonly filter?: ReactNode;
  readonly suggestions?: ReactNode;
  readonly enabled?: boolean;
}) {
  const sidebar = useContext(SidebarContext);
  const hasHost = useHasShellSidebarOverrideHost();
  const active =
    enabled && hasHost && sidebar?.state === 'open' && !sidebar.isMobile;
  useRegisterShellSidebarOverride(
    active
      ? {
          key: page,
          layout: 'contextual',
          content: (
            <nav aria-label={`${page} views`} className='group/toolbar-filters'>
              <div className='flex h-7 items-center justify-between ps-2 text-xs text-tertiary-token'>
                Views
                {filter}
              </div>
              {views.map(({ id, label, count }) => (
                <button
                  key={id}
                  type='button'
                  aria-pressed={id === selected}
                  onClick={() => onSelect(id)}
                  className={getSidebarNavRowClassName({
                    active: id === selected,
                    className: 'flex justify-between text-start',
                  })}
                >
                  <span className='truncate'>{label}</span>
                  {count !== undefined && (
                    <span className='tabular-nums'>{count}</span>
                  )}
                </button>
              ))}
              {suggestions}
            </nav>
          ),
        }
      : null
  );
  return active;
}

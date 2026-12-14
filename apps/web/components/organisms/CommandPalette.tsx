'use client';

// @coverage-via apps/web/tests/unit/organisms/CommandPalette.test.tsx

import { COPY_FALLBACKS } from '@/data/copyFallbacks';

/**
 * CommandPalette — global Cmd+K shell.
 *
 * The visual surface, search, keyboard model, registry-driven entries
 * (skills + nav + entity rows), and entity routing all live in
 * `SharedCommandPalette` (`CmdKPalette`). This file owns:
 *   - the `Cmd+K` global keydown trigger,
 *   - feeding the palette its `profileId` from `DashboardDataContext`,
 *   - injecting the "Recent chats" section as an additional source.
 */

import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
} from 'react';
import { DashboardDataContext } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import type { PaletteSection } from '@/components/organisms/SharedCommandPalette';
import { APP_ROUTES } from '@/constants/routes';
import {
  useHeaderActions,
  useOptionalHeaderActions,
} from '@/contexts/HeaderActionsContext';
import {
  APP_SHELL_WORKSPACES,
  getCurrentAppShellWorkspace,
  getNextAppShellWorkspace,
} from '@/lib/app-shell/workspaces';
import type { EntityRef } from '@/lib/commands/entities';
import {
  DEFAULT_PALETTE_SECTION_LIMIT,
  getPaletteConversationSubtitle,
  rankPaletteConversations,
} from '@/lib/commands/palette-ranking';
import type { NavCommand } from '@/lib/commands/registry';
import { WORKSPACE_SWITCH_SHORTCUT } from '@/lib/keyboard-shortcuts';
import {
  buildOperatorCommands,
  isOvieSurface,
  type OperatorCommand,
} from '@/lib/ovie/operator-commands';
import { useChatConversationsQuery } from '@/lib/queries/useChatConversationsQuery';
import { isFormElement } from '@/lib/utils/keyboard';
import {
  OPEN_COMMAND_PALETTE_EVENT,
  preloadCommandPaletteChunk,
} from './command-palette-events';

const RECENT_CHAT_QUERY_LIMIT = 50;

// The controller stays synchronous so the shell can open/close search before
// its list and query UI loads. The main-plane surface mounts only while open.
const CmdKPalette = dynamic(
  () => import('./CmdKPalette').then(module => module.CmdKPalette),
  { ssr: false }
);

function getCurrentConversationId(pathname: string): string | null {
  const chatPrefix = `${APP_ROUTES.CHAT}/`;
  if (!pathname.startsWith(chatPrefix)) return null;
  return pathname.slice(chatPrefix.length).split('/')[0] || null;
}

function isCommandPaletteShortcutTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    Boolean(target.closest('[data-surface="cmdk"]'))
  );
}

function CommandPaletteDialog() {
  const dashboardData = useContext(DashboardDataContext);
  const { closeCommandPalette, isCommandPaletteOpen } = useHeaderActions();
  if (!dashboardData || !isCommandPaletteOpen) {
    return null;
  }

  return (
    <CommandPaletteInner
      profileId={dashboardData.selectedProfile?.id}
      isAdmin={dashboardData.isAdmin}
      open
      onOpenChange={next => {
        if (!next) closeCommandPalette();
      }}
      presentation='dialog'
    />
  );
}

export function CommandPalette() {
  // Read the context directly so we don't hit the throwing useDashboardData
  // hook. The palette is only useful inside authenticated shells where the
  // DashboardDataProvider and QueryClient are mounted. On pre-auth routes
  // (e.g., when AuthShellWrapper renders without its inner providers) it
  // should be a no-op instead of crashing.
  const dashboardData = useContext(DashboardDataContext);
  const headerActions = useOptionalHeaderActions();
  // Warm the palette chunk at idle so the first Cmd+K opens instantly
  // instead of waiting on a cold dynamic import.
  useEffect(() => {
    if (typeof globalThis.requestIdleCallback === 'function') {
      const idleId = globalThis.requestIdleCallback(() => {
        void preloadCommandPaletteChunk();
      });
      return () => {
        globalThis.cancelIdleCallback(idleId);
      };
    }
    const timer = globalThis.setTimeout(() => {
      void preloadCommandPaletteChunk();
    }, 0);
    return () => {
      globalThis.clearTimeout(timer);
    };
  }, []);
  if (!dashboardData || !headerActions) {
    return null;
  }

  return (
    <>
      <CommandPaletteController />
      <CommandPaletteDialog />
    </>
  );
}

/**
 * @deprecated Cmd+K mounts the dialog overlay via {@link CommandPalette}.
 * Kept as a no-op so older call sites do not render a second surface.
 */
export function CommandPaletteMainSurface() {
  return null;
}

interface CommandPaletteInnerProps {
  readonly profileId: string | undefined;
  readonly isAdmin: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly presentation: 'main' | 'dialog';
  readonly onHeaderChange?: (header: ReactNode | null) => void;
}

function CommandPaletteController() {
  const { closeCommandPalette, isCommandPaletteOpen, openCommandPalette } =
    useHeaderActions();

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.repeat
      ) {
        return;
      }
      // Close while the palette chunk is still loading (before Dialog mounts).
      if (
        event.key === 'Escape' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        !isFormElement(event.target) &&
        isCommandPaletteOpen
      ) {
        event.preventDefault();
        closeCommandPalette();
        return;
      }
      const isK = event.key === 'k' || event.key === 'K';
      if (!isK || !(event.metaKey || event.ctrlKey)) return;
      if (
        event.shiftKey ||
        event.altKey ||
        (event.metaKey && event.ctrlKey) ||
        (isFormElement(event.target) &&
          !isCommandPaletteShortcutTarget(event.target))
      ) {
        return;
      }
      event.preventDefault();
      if (isCommandPaletteOpen) closeCommandPalette();
      else openCommandPalette();
    }
    // Capture so a focused drawer or menu cannot swallow Cmd/Ctrl+K.
    // Editors still own the shortcut via the isFormElement guard above.
    globalThis.addEventListener('keydown', onKeyDown, true);
    globalThis.addEventListener(OPEN_COMMAND_PALETTE_EVENT, openCommandPalette);
    return () => {
      globalThis.removeEventListener('keydown', onKeyDown, true);
      globalThis.removeEventListener(
        OPEN_COMMAND_PALETTE_EVENT,
        openCommandPalette
      );
    };
  }, [closeCommandPalette, isCommandPaletteOpen, openCommandPalette]);

  return null;
}

function CommandPaletteInner({
  profileId,
  isAdmin,
  open,
  onOpenChange,
  presentation,
  onHeaderChange,
}: CommandPaletteInnerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const operatorMode = isOvieSurface(pathname);

  const { data: conversations } = useChatConversationsQuery({
    limit: RECENT_CHAT_QUERY_LIMIT,
    enabled: open && !operatorMode,
  });

  // Recent chats are not part of the
  // command registry — they're palette-local. We fold them into a synthetic
  // entity section so the shared list+keyboard machinery picks them up.
  const additionalSections = useMemo<PaletteSection[]>(() => {
    const sections: PaletteSection[] = [];
    if (operatorMode) {
      // Ovie: operator destinations and web tools replace the customer rows.
      const toItem = (command: OperatorCommand) => ({
        kind: 'nav' as const,
        nav: {
          kind: 'nav' as const,
          id: command.id,
          label: command.label,
          description: command.description,
          iconName: command.external ? 'ExternalLink' : 'ArrowRight',
          surfaces: ['cmdk' as const],
          href: command.href,
          ...(command.shortcutLabel
            ? { shortcutLabel: command.shortcutLabel }
            : {}),
        } satisfies NavCommand,
      });
      const commands = buildOperatorCommands();
      sections.push(
        {
          id: 'ovie-go',
          label: 'Go To',
          items: commands.filter(c => c.group === 'go').map(toItem),
        },
        {
          id: 'ovie-open',
          label: 'Open',
          items: commands.filter(c => c.group === 'open').map(toItem),
        }
      );
    }
    if (isAdmin) {
      const currentWorkspace = getCurrentAppShellWorkspace(pathname);
      const nextWorkspace = getNextAppShellWorkspace(
        APP_SHELL_WORKSPACES,
        currentWorkspace.id
      );
      if (nextWorkspace) {
        const nav: NavCommand = {
          kind: 'nav',
          id: 'switch-workspace',
          label: `Switch to ${nextWorkspace.label}`,
          description: 'Change the active workspace.',
          iconName: 'Columns2',
          surfaces: ['cmdk'],
          href: nextWorkspace.href,
          shortcutLabel: WORKSPACE_SWITCH_SHORTCUT.keys,
        };
        sections.push({
          id: 'workspace-actions',
          label: 'Workspace',
          items: [{ kind: 'nav', nav }],
        });
      }
    }
    if (!operatorMode && conversations && conversations.length > 0) {
      const currentConversationId = getCurrentConversationId(pathname);
      const rankedConversations = rankPaletteConversations(
        conversations,
        currentConversationId
      );
      sections.push({
        id: 'recent-chats',
        label: 'Recent Chats',
        defaultItemLimit: DEFAULT_PALETTE_SECTION_LIMIT,
        items: rankedConversations.map(convo => {
          const entity: EntityRef = {
            kind: 'track', // Reuses the generic Music2 fallback art.
            id: `thread:${convo.id}`,
            label: convo.title || COPY_FALLBACKS.conversation,
            meta: {
              kind: 'track',
              subtitle: getPaletteConversationSubtitle(
                convo,
                currentConversationId
              ),
            },
          };
          return { kind: 'entity', entity };
        }),
      });
    }
    return sections;
  }, [conversations, isAdmin, operatorMode, pathname]);

  const handleAdditionalSelect = useCallback(
    (id: string) => {
      // Recent-thread entity ids are namespaced; strip the prefix.
      if (id.startsWith('ovie-go:')) {
        router.push(id.slice('ovie-go:'.length));
        return;
      }
      if (id.startsWith('ovie-open:')) {
        globalThis.open(
          id.slice('ovie-open:'.length),
          '_blank',
          'noopener,noreferrer'
        );
        return;
      }
      if (id.startsWith('thread:')) {
        const threadId = id.slice('thread:'.length);
        router.push(`${APP_ROUTES.CHAT}/${threadId}`);
        return;
      }
      if (id === 'switch-workspace') {
        const currentWorkspace = getCurrentAppShellWorkspace(pathname);
        const nextWorkspace = getNextAppShellWorkspace(
          APP_SHELL_WORKSPACES,
          currentWorkspace.id
        );
        // Mode is owned by the server layout, which client navigation retains.
        if (nextWorkspace) globalThis.location.assign(nextWorkspace.href);
      }
    },
    [pathname, router]
  );

  return (
    <CmdKPalette
      profileId={profileId ?? ''}
      open={open}
      onOpenChange={onOpenChange}
      additionalSectionsAfter={additionalSections}
      onAdditionalSelect={handleAdditionalSelect}
      presentation={presentation}
      onHeaderChange={onHeaderChange}
      operatorMode={operatorMode}
    />
  );
}

import {
  CheckSquare,
  Home,
  IdCard,
  Inbox,
  Layers,
  type LucideIcon,
  SquarePen,
  User,
} from 'lucide-react';
import type { NavItem } from '@/components/features/dashboard/dashboard-nav/types';
import { APP_ROUTES } from '@/constants/routes';
import { PRODUCT_ONTOLOGY } from '@/data/productOntology';
import type { AppShellMode } from '@/types/app-shell';

/** Canonical shell sidebar contract version (JOV-16959). */
export const SHELL_SIDEBAR_IA_VERSION = 'shell-sidebar-ia/v1' as const;

/** Fixed shell sidebar slots — workspaces may vary data only (JOV-17154). */
export const SHELL_SIDEBAR_SLOTS = [
  'titlebar',
  'primary',
  'followUp',
  'groups',
  'spacer',
  'footer',
] as const;

export type ShellSidebarSlot = (typeof SHELL_SIDEBAR_SLOTS)[number];

/**
 * Shared primary slot ids across Jovie and Ovie workspaces. Labels resolve per
 * workspace; structure and order are identical (canon/PRODUCT mirror).
 */
export const SHELL_SIDEBAR_PRIMARY_SLOT_IDS = [
  'home',
  'library',
  'audience',
  'presence',
] as const;

export type ShellSidebarPrimarySlotId =
  (typeof SHELL_SIDEBAR_PRIMARY_SLOT_IDS)[number];

export const SHELL_SIDEBAR_FOLLOW_UP_SECTION_KEY = 'follow-up' as const;
/** Legacy pen-rail chat row id — chat merges into Home for shell ship (JOV-16959). */
export const SHELL_SIDEBAR_COMMAND_ITEM_ID = 'chat' as const;

export type ShellSidebarWorkspace = Extract<AppShellMode, 'customer' | 'ov'>;

/** Structural IA fingerprint — must match for every workspace (guardrail). */
export interface ShellSidebarIaStructure {
  readonly version: typeof SHELL_SIDEBAR_IA_VERSION;
  readonly primary: readonly ShellSidebarPrimarySlotId[];
  readonly followUpItemId: 'tasks' | 'inbox';
  readonly commandItemId: typeof SHELL_SIDEBAR_COMMAND_ITEM_ID;
}

const CUSTOMER_PRIMARY_ICONS: Record<ShellSidebarPrimarySlotId, LucideIcon> = {
  home: Home,
  library: Layers,
  audience: IdCard,
  presence: User,
};

const OPERATOR_PRIMARY_ICONS: Record<ShellSidebarPrimarySlotId, LucideIcon> = {
  home: Home,
  library: Layers,
  audience: IdCard,
  presence: User,
};

function primaryCustomer(): readonly NavItem[] {
  return [
    {
      name: 'Home',
      href: APP_ROUTES.DASHBOARD,
      id: 'home',
      icon: CUSTOMER_PRIMARY_ICONS.home,
      iconName: 'Home',
      tier: 'core',
      description: 'Review attention, approvals, and replies',
    },
    {
      name: PRODUCT_ONTOLOGY.identity.label,
      href: PRODUCT_ONTOLOGY.identity.canonicalRoute,
      id: 'presence',
      icon: CUSTOMER_PRIMARY_ICONS.presence,
      iconName: 'User',
      tier: 'core',
      description: PRODUCT_ONTOLOGY.identity.definition,
    },
    {
      name: PRODUCT_ONTOLOGY.work.label,
      href: PRODUCT_ONTOLOGY.work.canonicalRoute,
      id: 'library',
      icon: CUSTOMER_PRIMARY_ICONS.library,
      iconName: 'Layers',
      tier: 'core',
      description: PRODUCT_ONTOLOGY.work.definition,
    },
    {
      name: 'Audience',
      href: APP_ROUTES.CONTACTS_AUDIENCE,
      id: 'audience',
      icon: CUSTOMER_PRIMARY_ICONS.audience,
      tier: 'core',
      description: 'Understand and reach your audience',
    },
  ] as const;
}

/** Ontology labels on every workspace; hrefs mirror the company loop (PRODUCT). */
function primaryOperator(): readonly NavItem[] {
  return [
    {
      name: 'Home',
      href: APP_ROUTES.ADMIN_NOW,
      id: 'home',
      icon: OPERATOR_PRIMARY_ICONS.home,
      iconName: 'Home',
      tier: 'core',
      description: 'What matters now, shipping, and the composer',
    },
    {
      name: PRODUCT_ONTOLOGY.work.label,
      href: APP_ROUTES.ADMIN_SHIPPING,
      id: 'library',
      icon: OPERATOR_PRIMARY_ICONS.library,
      iconName: 'Layers',
      tier: 'core',
      description: 'Shipping pipeline and company releases in flight',
    },
    {
      name: 'Audience',
      href: APP_ROUTES.ADMIN_PEOPLE,
      id: 'audience',
      icon: OPERATOR_PRIMARY_ICONS.audience,
      iconName: 'IdCard',
      tier: 'core',
      description: 'People, customers, and growth surfaces',
    },
    {
      name: PRODUCT_ONTOLOGY.identity.label,
      href: APP_ROUTES.ADMIN_OPERATIONS,
      id: 'presence',
      icon: OPERATOR_PRIMARY_ICONS.presence,
      iconName: 'User',
      tier: 'core',
      description: 'Fleet health and operator presence',
    },
  ] as const;
}

function followUpCustomer(): readonly NavItem[] {
  return [
    {
      name: 'Tasks',
      href: APP_ROUTES.TASKS,
      id: 'tasks',
      icon: CheckSquare,
      iconName: 'CheckSquare',
      tier: 'core',
      description: 'Open the task workspace',
    },
  ] as const;
}

function followUpOperator(): readonly NavItem[] {
  return [
    {
      name: 'Operator Inbox',
      href: APP_ROUTES.ADMIN_INBOX,
      id: 'inbox',
      icon: Inbox,
      iconName: 'Inbox',
      tier: 'core',
      description: 'Operator decision requests that need your attention',
    },
  ] as const;
}

export function shellSidebarChatNavItem(
  workspace: ShellSidebarWorkspace
): NavItem {
  return {
    name: 'New Chat',
    href: workspace === 'ov' ? APP_ROUTES.ADMIN_CHAT : APP_ROUTES.CHAT,
    id: SHELL_SIDEBAR_COMMAND_ITEM_ID,
    icon: SquarePen,
    iconName: 'SquarePen',
    tone: 'primary',
    tier: 'core',
    description: 'Start a new conversation',
  };
}

export function shellSidebarChatHref(workspace: ShellSidebarWorkspace): string {
  return shellSidebarChatNavItem(workspace).href;
}

export function resolveShellSidebarPrimaryNavigation(
  workspace: ShellSidebarWorkspace
): readonly NavItem[] {
  return workspace === 'ov' ? primaryOperator() : primaryCustomer();
}

export function resolveShellSidebarFollowUpNavigation(
  workspace: ShellSidebarWorkspace
): readonly NavItem[] {
  return workspace === 'ov' ? followUpOperator() : followUpCustomer();
}

/**
 * Desktop sidebar place order (Home, Work, Audience, Profile). Same permutation
 * for every workspace.
 */
/** Tim 2026-12-07 ship order: Home, workspace follow-up (Inbox/Tasks), data rows. */
export function resolveShellSidebarShipRailItems(
  workspace: ShellSidebarWorkspace
): readonly NavItem[] {
  const canonical = resolveShellSidebarCanonicalNavigation(workspace);
  const followUp = resolveShellSidebarFollowUpNavigation(workspace);
  const home = canonical.find(item => item.id === 'home');
  const dataRows = canonical.filter(item => item.id !== 'home');
  if (!home) return canonical;
  const follow = followUp[0];
  return follow
    ? ([home, follow, ...dataRows] as const)
    : ([home, ...dataRows] as const);
}

export function resolveShellSidebarCanonicalNavigation(
  workspace: ShellSidebarWorkspace
): readonly NavItem[] {
  const primary = resolveShellSidebarPrimaryNavigation(workspace);
  const byId = Object.fromEntries(
    primary.map(item => [item.id, item])
  ) as Record<ShellSidebarPrimarySlotId, NavItem>;
  return SHELL_SIDEBAR_PRIMARY_SLOT_IDS.map(id => byId[id]);
}

/** @deprecated Customer-only name; prefer {@link resolveShellSidebarPrimaryNavigation}. */
export function shellSidebarCustomerPrimaryNavigation(): readonly NavItem[] {
  return primaryCustomer();
}

export function shellSidebarIaStructure(
  workspace: ShellSidebarWorkspace
): ShellSidebarIaStructure {
  return {
    version: SHELL_SIDEBAR_IA_VERSION,
    primary: SHELL_SIDEBAR_PRIMARY_SLOT_IDS,
    followUpItemId: workspace === 'ov' ? 'inbox' : 'tasks',
    commandItemId: SHELL_SIDEBAR_COMMAND_ITEM_ID,
  };
}

/** Compare workspaces — primary slot ids and section keys must be identical. */
export function shellSidebarIaStructureFingerprint(): string {
  return JSON.stringify({
    version: SHELL_SIDEBAR_IA_VERSION,
    primary: SHELL_SIDEBAR_PRIMARY_SLOT_IDS,
    followUpSection: SHELL_SIDEBAR_FOLLOW_UP_SECTION_KEY,
    command: SHELL_SIDEBAR_COMMAND_ITEM_ID,
  });
}

/** Mac / native chat command: match web pen-rail row geometry (JOV-7878, JOV-16959). */
export const SHELL_SIDEBAR_CHAT_COMMAND_SPEC = {
  webPenRowClass: 'sidebar-pen-entry sidebar-pen-chat',
  webLabel: 'Chat',
  nativeMaxButtonHeightPx: 48,
  nativeFontSizePt: 16,
  nativeFontWeight: 'semibold' as const,
} as const;

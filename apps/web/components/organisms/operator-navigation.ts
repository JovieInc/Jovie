import {
  Activity,
  BadgeCheck,
  Banknote,
  BatteryCharging,
  Bot,
  Briefcase,
  Cable,
  Flag,
  FolderKanban,
  Gauge,
  Image as ImageIcon,
  Inbox,
  LayoutDashboard,
  ListChecks,
  ListMusic,
  type LucideIcon,
  Map,
  MessageSquare,
  MessagesSquare,
  SearchCheck,
  Send,
  Share2,
  TrendingUp,
  Truck,
  Users,
} from 'lucide-react';
import {
  ADMIN_NAV_REGISTRY,
  ADMIN_WORKSPACE_TABS,
  type AdminNavigationSection,
  type AdminWorkspaceId,
} from '@/constants/admin-navigation';
import { APP_ROUTES } from '@/constants/routes';
import type { NavItem } from '@/features/dashboard/dashboard-nav/types';

const OPERATOR_ICON_BY_ID = {
  overview: LayoutDashboard,
  chat: MessageSquare,
  certifications: BadgeCheck,
  outbound: Send,
  product: Flag,
  operations: Gauge,
  agents: Bot,
  inbox: Inbox,
  ops: Gauge,
  shipping: Truck,
  people: Users,
  interviews: MessagesSquare,
  growth: FolderKanban,
  platform_connections: Cable,
  playlists: ListMusic,
  presence: SearchCheck,
  activity: Activity,
  investors: Briefcase,
  feature_registry: ListChecks,
  screenshots: ImageIcon,
  costs: Banknote,
  capacity: BatteryCharging,
  revenue_lift: TrendingUp,
  share_studio: Share2,
  system_map: Map,
  features: Flag,
} as const satisfies Record<AdminWorkspaceId, LucideIcon>;

export interface OperatorNavItem extends Omit<NavItem, 'badge'> {
  readonly label: string;
  readonly registryId: AdminWorkspaceId;
  readonly section: AdminNavigationSection;
}

/**
 * UI adapter for the canonical operator registry. Desktop and mobile renderers
 * consume this exact array so labels, destinations, order, and icons cannot
 * drift between viewports.
 */
export const OPERATOR_NAV_ITEMS: readonly OperatorNavItem[] =
  ADMIN_NAV_REGISTRY.map(item => ({
    id: `ov_${item.id}`,
    registryId: item.id,
    name: item.label,
    label: item.label,
    href: item.href,
    description: item.description,
    section: item.section,
    icon: OPERATOR_ICON_BY_ID[item.id],
  }));

/** Group label type for every block in the OV sidebar (sections and lists). */
export const OPERATOR_NAV_GROUP_LABEL =
  'mb-1.5 block ps-(--app-shell-sidebar-label-inset) pe-(--app-shell-sidebar-inset) text-xs font-caption tracking-normal text-sidebar-muted';

/**
 * Ovie has six primary destinations plus collapsed Company and Tools groups.
 * Primary navigation needs no group label; a group opens on demand and stays
 * open while one of its destinations is active.
 */
export interface OperatorNavSection {
  readonly id: 'home' | 'business' | 'tools';
  /** `null`: the group renders without a label. */
  readonly label: string | null;
  readonly collapsible: boolean;
  readonly items: readonly OperatorNavItem[];
}

export const OPERATOR_NAV_SECTIONS: readonly OperatorNavSection[] = [
  {
    id: 'home',
    label: null,
    collapsible: false,
    items: OPERATOR_NAV_ITEMS.filter(item => item.section === 'workspaces'),
  },
  {
    // Tim's swipe (2026-10-25 01:31Z) chose "Company" over "Business". The id
    // and the `business` section key stay, so routes and registry are stable.
    id: 'business',
    label: 'Company',
    collapsible: true,
    items: OPERATOR_NAV_ITEMS.filter(item => item.section === 'business'),
  },
  {
    id: 'tools',
    label: 'Tools',
    collapsible: true,
    items: OPERATOR_NAV_ITEMS.filter(item => item.section === 'utilities'),
  },
];

/**
 * Home is the OV index (`/app/ov`) and matches only exactly; the chat route
 * renders the same Home. Every other operator destination owns its nested
 * routes.
 */
export function isOperatorNavigationHrefActive(
  pathname: string,
  href: string
): boolean {
  if (href === APP_ROUTES.HUD) {
    return pathname === href;
  }

  if (href === APP_ROUTES.OV) {
    return pathname === href || pathname === APP_ROUTES.ADMIN_CHAT;
  }

  // Agents is both a Fleet view tab and its own sidebar destination; only the
  // Fleet row should light for sibling Fleet views (Health, Room).
  if (href === APP_ROUTES.ADMIN_AGENTS) {
    return (
      pathname === APP_ROUTES.ADMIN_AGENTS ||
      pathname.startsWith(`${APP_ROUTES.ADMIN_AGENTS}/`)
    );
  }

  const views = Object.values(ADMIN_WORKSPACE_TABS).find(tabs =>
    tabs.some(tab => tab.href === href)
  );
  if (views) {
    return views.some(
      tab => pathname === tab.href || pathname.startsWith(`${tab.href}/`)
    );
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

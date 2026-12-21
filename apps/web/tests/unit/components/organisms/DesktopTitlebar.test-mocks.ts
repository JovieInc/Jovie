import { vi } from 'vitest';

vi.mock('next/navigation', () => ({
  usePathname: () => '/app',
}));

vi.mock('@/contexts/ShellSidebarOverrideContext', () => ({
  useShellSidebarOverride: () => null,
}));

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  useDashboardData: () => ({
    inboxNavigation: { state: 'empty', pendingCount: 0 },
  }),
  useOptionalDashboardData: () => ({
    inboxNavigation: { state: 'empty', pendingCount: 0 },
  }),
}));

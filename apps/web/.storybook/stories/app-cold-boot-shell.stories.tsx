import '../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { resolveShellRouteSkeleton } from '@/app/app/(shell)/shell-route-skeleton';
import { AppShellSkeleton } from '@/components/organisms/AppShellSkeleton';
import { APP_ROUTES } from '@/constants/routes';

/**
 * The first frame of a signed-in cold boot. `app/app/loading.tsx` and the
 * `(shell)` layout's Suspense fallback both draw exactly this for a route, so
 * the swap between the two boundaries is invisible (desktop launch flicker).
 */
function ColdBootShell({
  pathname,
  sidebarCollapsed = false,
}: {
  readonly pathname: string;
  readonly sidebarCollapsed?: boolean;
}) {
  return (
    <AppShellSkeleton
      main={resolveShellRouteSkeleton(pathname)}
      sidebarCollapsed={sidebarCollapsed}
    />
  );
}

const meta = {
  title: 'Shell/Cold Boot',
  component: ColdBootShell,
  parameters: { layout: 'fullscreen' },
  args: { pathname: APP_ROUTES.CHAT },
} satisfies Meta<typeof ColdBootShell>;

export default meta;
type Story = StoryObj<typeof meta>;

/** /app/chat is the desktop app's entry route. */
export const Chat: Story = {};

/** Same frame when the user left the sidebar collapsed. */
export const ChatCollapsedSidebar: Story = {
  args: { sidebarCollapsed: true },
};

export const Tasks: Story = {
  args: { pathname: APP_ROUTES.TASKS },
};

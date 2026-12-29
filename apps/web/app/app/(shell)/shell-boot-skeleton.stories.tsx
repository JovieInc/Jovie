import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { APP_ROUTES } from '@/constants/routes';
import { renderShellBootSkeleton } from './shell-boot-skeleton';

/** Cold-boot shell frame shared by `app/app/loading.tsx` and the layout Suspense fallback. */
function ShellBootSkeletonPreview({
  pathname,
  brandVariant = 'jovie',
  sidebarExpanded = true,
}: {
  readonly pathname: string | null;
  readonly brandVariant?: 'jovie' | 'ov';
  readonly sidebarExpanded?: boolean;
}) {
  return renderShellBootSkeleton({
    pathname,
    sidebarStateCookie: sidebarExpanded ? 'true' : 'false',
    brandVariant,
  });
}

const meta = {
  title: 'App/Shell/Boot Skeleton',
  component: ShellBootSkeletonPreview,
  parameters: { layout: 'fullscreen' },
  args: {
    pathname: APP_ROUTES.DASHBOARD,
    brandVariant: 'jovie',
    sidebarExpanded: true,
  },
} satisfies Meta<typeof ShellBootSkeletonPreview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Dashboard: Story = {};

export const Chat: Story = {
  args: { pathname: APP_ROUTES.CHAT },
};

export const OvMode: Story = {
  args: { pathname: APP_ROUTES.DASHBOARD, brandVariant: 'ov' },
};

export const CollapsedSidebar: Story = {
  args: { pathname: APP_ROUTES.LIBRARY, sidebarExpanded: false },
};

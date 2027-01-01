import { Button } from '@jovie/ui/atoms/button';
import { HEADER_CONTROL_SLOT_CLASSNAME } from '@jovie/ui/atoms/button-contract';
import { CompositeField } from '@jovie/ui/atoms/composite-field';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { DashboardHeaderActionButton } from '@/components/features/dashboard/atoms/DashboardHeaderActionButton';
import { APP_CONTROL_BUTTON_CLASS } from '@/components/molecules/page-toolbar-classes';

/**
 * Compact app control height fixture (TIM-86).
 *
 * Composes the real consumers of the 28px control token
 * (`--app-shell-control-height-sm` → `h-app-control-sm`) so Playwright
 * (`tests/e2e/storybook-control-height.spec.ts`) measures the geometry the
 * product actually renders instead of a synthetic box. The token must resolve
 * through `tailwind-foundation.css`'s `--spacing-app-control-sm`; the legacy
 * `tailwind.config.js` theme is not loaded by Tailwind v4, so a missing theme
 * entry silently collapses every one of these controls to content height.
 */

function ControlCanvas({ children }: { readonly children: ReactNode }) {
  return (
    <div className='min-h-[240px] w-full bg-(--app-shell-content-surface) p-8'>
      <p className='mb-6 text-xs text-secondary-token'>
        Compact app controls: the shared 28px control height applied to the
        composite field, the shared toolbar button, and the workspace header
        action.
      </p>
      <div className='flex flex-col items-start gap-6'>{children}</div>
    </div>
  );
}

const meta = {
  title: 'Design System/Compact Control Height',
  parameters: {
    layout: 'fullscreen',
  },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const ComposedControls: Story = {
  render: () => (
    <ControlCanvas>
      <CompositeField
        shape='md'
        size='sm'
        surface='shell'
        className='w-80'
        data-control-fixture='composite-field'
      >
        <input
          aria-label='Artist handle'
          className='min-w-0 flex-1 bg-transparent text-app text-primary-token outline-none'
          placeholder='artist handle'
        />
      </CompositeField>
      <button
        type='button'
        className={APP_CONTROL_BUTTON_CLASS}
        data-control-fixture='toolbar-button'
      >
        Export CSV
      </button>
      <div
        data-control-fixture='header-slot'
        className={HEADER_CONTROL_SLOT_CLASSNAME}
      >
        <DashboardHeaderActionButton
          ariaLabel='Add release'
          icon={<Plus aria-hidden='true' />}
          label='Add release'
        />
      </div>
      {(['sm', 'md', 'lg', 'marketing'] as const).map(size => (
        <div
          key={size}
          data-control-fixture='standard'
          className='flex h-10 items-center gap-4'
        >
          <Button size={size}>Save changes</Button>
          <Button size={size} loading>
            Save changes
          </Button>
        </div>
      ))}
    </ControlCanvas>
  ),
};

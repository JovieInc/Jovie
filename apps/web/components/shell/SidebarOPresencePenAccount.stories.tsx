import '../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { createRef } from 'react';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import { SidebarOPresencePenAccount } from './SidebarOPresencePenAccount';

const meta = {
  title: 'Shell/SidebarOPresencePenAccount',
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='group w-(--app-shell-sidebar-width) bg-sidebar text-primary-token'>
        <div data-sidebar-o-presence=''>
          <Story />
        </div>
      </div>
    ),
  ],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function PenAccountFixture({ name }: { readonly name: string }) {
  return (
    <SidebarOPresencePenAccount
      footerRef={createRef()}
      glyph={
        <span data-o-glyph='' className='sidebar-o-glyph flex justify-center'>
          <BrandLogo
            size='compact'
            className='size-(--app-shell-sidebar-icon-size)'
            variant='ov'
            rounded
            aria-hidden
          />
        </span>
      }
      visiblePlayer={undefined}
      collapsed={false}
      inert={false}
      revealed={false}
      showUpdate={false}
      painted={null}
      account={status => (
        <button
          type='button'
          data-sidebar-footer-trigger=''
          className='sidebar-footer-account h-(--app-shell-sidebar-row-height) w-full gap-x-(--app-shell-sidebar-icon-gap) px-(--app-shell-sidebar-inset) grid-cols-(--app-shell-sidebar-nav-grid) grid'
        >
          <span className='sidebar-footer-mark inline-flex' data-seam=''>
            {status.mark}
          </span>
          <span className='sr-only'>Open user menu for {name}</span>
        </button>
      )}
    />
  );
}

export const WithAccount: Story = {
  render: () => <PenAccountFixture name='Tim White' />,
};

export const LongContent: Story = {
  render: () => (
    <PenAccountFixture name='Timothy Montgomery-Whitefield the Third' />
  ),
};

export const PermissionDenied: Story = {
  render: () => <PenAccountFixture name='Viewer (read only)' />,
};

export const RtlOverflow: Story = {
  render: () => (
    <div dir='rtl'>
      <PenAccountFixture name='טים וייט' />
    </div>
  ),
};

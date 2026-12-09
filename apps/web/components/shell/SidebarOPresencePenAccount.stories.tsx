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

export const WithAccount: Story = {
  render: () => (
    <SidebarOPresencePenAccount
      footerRef={createRef()}
      href='/app/chat'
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
      account={() => (
        <button
          type='button'
          data-sidebar-footer-trigger=''
          className='sidebar-footer-account h-(--app-shell-sidebar-row-height) w-full gap-x-(--app-shell-sidebar-icon-gap) px-(--app-shell-sidebar-inset) grid-cols-(--app-shell-sidebar-nav-grid) grid'
        >
          <span className='sidebar-footer-mark inline-flex' data-seam='' />
          <span className='truncate text-2xs'>Tim White</span>
        </button>
      )}
    />
  ),
};

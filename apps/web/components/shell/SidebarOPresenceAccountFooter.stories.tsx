import '../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { RefObject } from 'react';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import { SidebarOPresenceAccountFooter } from './SidebarOPresenceAccountFooter';

const footerRef = { current: null } as RefObject<HTMLDivElement | null>;

function FooterFixture({ name }: { readonly name: string }) {
  return (
    <SidebarOPresenceAccountFooter
      footerRef={footerRef}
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
      visiblePlayer={null}
      account={
        <button
          type='button'
          data-sidebar-footer-trigger=''
          className='sidebar-footer-account h-(--app-shell-sidebar-row-height) w-full gap-x-(--app-shell-sidebar-icon-gap) px-(--app-shell-sidebar-inset) grid-cols-(--app-shell-sidebar-nav-grid) grid'
        >
          <span className='sidebar-footer-mark inline-flex' data-seam='' />
          <span className='truncate text-2xs'>{name}</span>
        </button>
      }
      statusLabel=''
    />
  );
}

const meta = {
  title: 'Shell/SidebarOPresenceAccountFooter',
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='group w-(--app-shell-sidebar-width) bg-sidebar text-primary-token'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  render: () => (
    <SidebarOPresenceAccountFooter
      footerRef={footerRef}
      href='/app/chat'
      glyph={
        <span data-o-glyph='' className='sidebar-o-glyph flex justify-center'>
          <BrandLogo
            size='compact'
            className='size-(--app-shell-sidebar-icon-size)'
            variant='jovie'
            rounded
            aria-hidden
          />
        </span>
      }
      visiblePlayer={null}
      account={null}
      statusLabel=''
    />
  ),
};

export const WithAccount: Story = {
  render: () => <FooterFixture name='Tim White' />,
};

export const LongContent: Story = {
  render: () => (
    <FooterFixture name='Timothy Montgomery-Whitefield the Third' />
  ),
};

export const PermissionDenied: Story = {
  render: () => <FooterFixture name='Viewer (read only)' />,
};

export const RtlOverflow: Story = {
  render: () => (
    <div dir='rtl'>
      <FooterFixture name='טים וייט' />
    </div>
  ),
};

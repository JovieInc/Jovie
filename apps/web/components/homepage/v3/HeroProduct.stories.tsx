import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { HeroArtistPage, HeroWorkspace } from './HeroProduct';
import './stage.css';
import './chapters.css';

function Frame({
  children,
  phone,
}: Readonly<{ children: ReactNode; phone?: boolean }>) {
  return (
    <div
      className='hv3'
      style={{
        position: 'relative',
        width: phone ? 312 : 1152,
        height: phone ? 560 : 640,
      }}
    >
      <div
        className={phone ? 'hv3-shot__phone' : 'hv3-shot__mac'}
        style={{ display: 'block' }}
      >
        {children}
      </div>
    </div>
  );
}

/** The homepage hero's product, filled with the demo creator (JOV-17979). */
const meta = {
  title: 'Marketing/Homepage v3/HeroProduct',
  component: HeroWorkspace,
  parameters: { layout: 'centered', backgrounds: { default: 'dark' } },
} satisfies Meta<typeof HeroWorkspace>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Computers: the Work table with its first release open in the panel. */
export const Workspace: Story = {
  render: () => (
    <Frame>
      <HeroWorkspace />
    </Frame>
  ),
};

/** Phones: the creator's public page, never a shrunk desktop. */
export const ArtistPage: Story = {
  render: () => (
    <Frame phone>
      <HeroArtistPage />
    </Frame>
  ),
};

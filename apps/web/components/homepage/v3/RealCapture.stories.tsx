import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { RealCapture } from './RealCapture';
import './phone.css';
import './product-ui.css';

function Frame({
  children,
  width,
  height,
  phone,
}: Readonly<{
  children: ReactNode;
  width: number;
  height: number;
  phone?: boolean;
}>) {
  return (
    <div className='hv3' style={{ position: 'relative', width, height }}>
      <div className={phone ? 'hv3-phone' : 'hv3-window'}>{children}</div>
    </div>
  );
}

/** A real capture of the app, filling its homepage frame from the top. */
const meta = {
  title: 'Marketing/Homepage v3/RealCapture',
  component: RealCapture,
  parameters: { layout: 'centered', backgrounds: { default: 'dark' } },
  args: { capture: 'releasesWorkspace', sizes: '720px' },
  render: args => (
    <Frame width={720} height={531}>
      <RealCapture {...args} />
    </Frame>
  ),
} satisfies Meta<typeof RealCapture>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Deep End open in the releases workspace, in the desktop window. */
export const ReleasesWorkspace: Story = {};

/** Tim's live profile in a phone frame, as the Profile chapter shows it. */
export const LiveProfile: Story = {
  args: { capture: 'profile', sizes: '310px' },
  render: args => (
    <Frame width={310} height={541} phone>
      <RealCapture {...args} />
    </Frame>
  ),
};

/** A release page in a phone frame, decorative beside a labelled parent. */
export const ReleasePageDecorative: Story = {
  args: { capture: 'releasePage', sizes: '310px', decorative: true },
  render: args => (
    <Frame width={310} height={541} phone>
      <RealCapture {...args} />
    </Frame>
  ),
};

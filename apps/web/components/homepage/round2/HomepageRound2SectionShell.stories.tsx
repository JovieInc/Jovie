import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomepageRound2Headline } from './HomepageRound2Headline';
import { HomepageRound2SectionShell } from './HomepageRound2SectionShell';

const meta = {
  title: 'Marketing/HomepageRound2/SectionShell',
  component: HomepageRound2SectionShell,
} satisfies Meta<typeof HomepageRound2SectionShell>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    anchorId: 'shell-preview',
    children: (
      <>
        <HomepageRound2Headline
          id='shell-preview-heading'
          text='One link. Every service.'
        />
        <p className='homepage-r2-section__body'>Body copy preview.</p>
      </>
    ),
  },
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomepageRound2Headline } from './HomepageRound2Headline';
import { HomepageRound2SectionFrame } from './HomepageRound2SectionFrame';

const meta = {
  title: 'Marketing/HomepageRound2/SectionFrame',
  component: HomepageRound2SectionFrame,
} satisfies Meta<typeof HomepageRound2SectionFrame>;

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

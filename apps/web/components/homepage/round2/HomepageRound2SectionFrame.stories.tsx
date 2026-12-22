import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HOMEPAGE_ROUND2_COPY } from '@/data/homepageRound2Copy';
import { HomepageRound2Headline } from './HomepageRound2Headline';
import {
  HomepageRound2CopySection,
  HomepageRound2SectionFrame,
} from './HomepageRound2SectionFrame';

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

/** The copy column and visual slot every round-2 product section shares. */
export const CopySectionCentered: Story = {
  args: { anchorId: HOMEPAGE_ROUND2_COPY.askJovie.id, children: null },
  render: () => (
    <HomepageRound2CopySection
      align='center'
      copy={HOMEPAGE_ROUND2_COPY.askJovie}
      visualClassName='homepage-r2-ask-shot'
      visualTestId='homepage-round2-copy-section-visual'
    >
      <p className='homepage-r2-section__body'>Visual slot preview.</p>
    </HomepageRound2CopySection>
  ),
};

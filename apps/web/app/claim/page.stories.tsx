import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { expect, within } from 'storybook/test';
import type { ClaimPageState } from '@/lib/claim/artist-offer-claim';
import ClaimPage from './page';

/** The page is an async server component, so a loader awaits its markup. */
const pageLoader = (state?: ClaimPageState) => async () => ({
  page: await ClaimPage({ searchParams: Promise.resolve({ state }) }),
});

const meta = {
  title: 'Claim/ClaimPage',
  parameters: {
    layout: 'fullscreen',
    nextjs: { appDirectory: true, navigation: { pathname: '/claim' } },
  },
  render: (_args, { loaded }) => <>{loaded.page as ReactNode}</>,
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** No claim yet: the offer and the artist search. */
export const Search: Story = { loaders: [pageLoader()] };

/** We turned the claim down: support is the only way on, so no search. */
export const TurnedDown: Story = {
  loaders: [pageLoader('turned_down')],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { level: 1 })).toHaveTextContent(
      "We couldn't confirm it's you"
    );
    await expect(
      canvas.getByRole('link', { name: 'Email Support' })
    ).toBeVisible();
    await expect(canvas.queryByRole('searchbox')).toBeNull();
  },
};

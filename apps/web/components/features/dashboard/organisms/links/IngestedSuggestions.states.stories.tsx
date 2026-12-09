import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, screen } from 'storybook/test';
import type { SuggestedLink } from './hooks/useSuggestions';
import { IngestedSuggestions } from './IngestedSuggestions';

/**
 * State coverage for accepted-ingest suggestions; the default look lives in
 * IngestedSuggestions.stories.tsx.
 */
const noop = () => undefined;

function suggestion(
  platformName: string,
  platformId: string,
  normalizedUrl: string
): SuggestedLink {
  return {
    platform: {
      id: platformId,
      name: platformName,
      category: 'social',
      icon: platformId,
      color: '6366f1',
      placeholder: `https://${platformId}.example`,
    },
    normalizedUrl,
    originalUrl: normalizedUrl,
    suggestedTitle: platformName,
    isValid: true,
    suggestionId: `${platformId}-suggestion`,
  };
}

const meta = {
  title: 'Features/Dashboard/Organisms/Links/IngestedSuggestions States',
  component: IngestedSuggestions,
  parameters: { layout: 'centered' },
  args: {
    suggestions: [
      suggestion('Instagram', 'instagram', 'https://instagram.com/tim'),
    ],
    onAccept: noop,
    onDismiss: noop,
  },
} satisfies Meta<typeof IngestedSuggestions>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: no pending suggestion renders nothing at all. */
export const Empty: Story = {
  args: { suggestions: [] },
  play: async () => {
    await expect(
      screen.queryByLabelText('Ingested Link Suggestions')
    ).toBeNull();
  },
};

/** Partial: a suggestion without an identity line shows only its platform. */
export const PartialPlatformOnly: Story = {
  args: {
    suggestions: [
      suggestion('Instagram', 'instagram', 'https://instagram.com/'),
    ],
  },
  play: async () => {
    await expect(
      screen.getByLabelText('Accept Instagram suggestion')
    ).toBeVisible();
  },
};

/** Long content: a long URL identity stays inside the pill row. */
export const LongContent: Story = {
  args: {
    suggestions: [
      suggestion(
        'TikTok',
        'tiktok',
        'https://tiktok.com/@timwhite/video/7312345678901234567?is_from_webapp=1&sender_device=pc'
      ),
    ],
  },
  play: async () => {
    await expect(
      screen.getByLabelText('Accept TikTok suggestion')
    ).toBeVisible();
  },
};

/** RTL overflow: Arabic chrome keeps the accept and dismiss controls aligned. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
  args: {
    suggestions: [
      suggestion('إنستغرام', 'instagram', 'https://instagram.com/tim'),
    ],
  },
  play: async () => {
    await expect(
      screen.getByLabelText('Accept إنستغرام suggestion')
    ).toBeVisible();
  },
};

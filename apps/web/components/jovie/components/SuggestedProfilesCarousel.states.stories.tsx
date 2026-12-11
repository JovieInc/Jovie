import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type React from 'react';
import { fn } from 'storybook/test';
import type { ProfileSuggestion } from '@/app/api/suggestions/route';
import { SuggestedProfilesCarousel } from './SuggestedProfilesCarousel';

/**
 * Rendered states of the suggested profiles carousel. The default stories live
 * in SuggestedProfilesCarousel.stories.tsx. Chat is founder locked against a
 * visual redesign; every state keeps the shipped cards.
 */
const rtlDecorator = (Story: () => React.JSX.Element) => (
  <div dir='rtl' lang='ar'>
    <Story />
  </div>
);

const baseSuggestion: ProfileSuggestion = {
  id: 'sug-1',
  type: 'dsp_match',
  platform: 'spotify',
  platformLabel: 'Spotify',
  title: 'DJ Example',
  subtitle: 'Spotify artist profile',
  imageUrl: null,
  externalUrl: null,
  confidence: 0.9,
};

const meta = {
  title: 'Jovie/Components/SuggestedProfilesCarousel/States',
  component: SuggestedProfilesCarousel,
  parameters: { layout: 'centered' },
  args: {
    suggestions: [baseSuggestion],
    isLoading: false,
    currentIndex: 0,
    total: 1,
    next: fn(),
    prev: fn(),
    confirm: fn(),
    reject: fn(),
    isActioning: false,
  },
} satisfies Meta<typeof SuggestedProfilesCarousel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing to suggest: the carousel occupies no space in the thread. */
export const EmptyNoSuggestions: Story = {
  args: { suggestions: [], total: 0 },
};

/** The confirm request failed: the card stays and the parent reports it. */
export const ErrorConfirmFailed: Story = {
  render: () => (
    <div className='space-y-2'>
      <SuggestedProfilesCarousel
        suggestions={[baseSuggestion]}
        isLoading={false}
        currentIndex={0}
        total={1}
        next={fn()}
        prev={fn()}
        confirm={() => Promise.reject(new Error('offline'))}
        reject={fn()}
        isActioning={false}
      />
      <p className='text-xs text-secondary-token'>
        Could not confirm this profile. Try again.
      </p>
    </div>
  ),
};

/** A suggestion with no artwork and no external profile link. */
export const PartialSuggestion: Story = {
  args: {
    suggestions: [{ ...baseSuggestion, imageUrl: null, externalUrl: null }],
  },
};

/** Long titles and subtitles wrap inside the same card. */
export const LongContentTitles: Story = {
  args: {
    suggestions: [
      {
        ...baseSuggestion,
        title: 'The Midnight Society Of After-Hours Romantic Producers',
        subtitle:
          'Spotify artist profile with twelve releases and a verified monthly audience',
      },
    ],
  },
};

/** Offline: the carousel keeps the card and waits for a retry. */
export const OfflineRetry: Story = {
  args: { isActioning: false },
  render: args => (
    <div className='space-y-2'>
      <SuggestedProfilesCarousel {...args} />
      <p className='text-xs text-secondary-token'>
        You are offline. Confirm this profile once you reconnect.
      </p>
    </div>
  ),
};

/** Right-to-left layout mirrors the card chrome. */
export const RtlOverflow: Story = {
  decorators: [rtlDecorator],
};

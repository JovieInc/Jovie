import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ChatPitchCard } from './ChatPitchCard';

const meta = {
  title: 'Jovie/ChatPitchCard/States',
  component: ChatPitchCard,
  parameters: { layout: 'fullscreen' },
  decorators: [
    function PitchFrame(Story) {
      return (
        <div className='w-full max-w-2xl bg-base p-4'>
          <Story />
        </div>
      );
    },
  ],
  args: { state: 'success', releaseTitle: 'Midnight Drive' },
} satisfies Meta<typeof ChatPitchCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: a finished run with no pitch text renders nothing. */
export const EmptyNoPitch: Story = {};

/** Partial: only some platforms returned copy; the rest are hidden. */
export const PartialSomePlatforms: Story = {
  args: {
    pitches: {
      spotify: 'A driving synth-pop single built for late-night playlists.',
      appleMusic: '',
      amazon: '',
      generic: 'Midnight Drive is a new synth-pop single.',
    },
  },
};

/** Long content: the entire draft stays editable. */
export const LongContent: Story = {
  args: {
    pitch: {
      destinationLabel: 'Spotify editorial',
      platform: 'spotify',
      target: 'playlist',
      subjectLine: 'New single: Midnight Drive',
      body: 'Midnight Drive is a driving synth-pop single built for late-night playlists. It pairs a pulsing bassline with bright, widescreen synths, and it follows a run of sold-out club dates where the track closed every set. The release lands on Friday with a video shot on location, a remix pack for DJs and a limited vinyl pressing for the fans who have asked for one since the first demo leaked.',
    },
  },
};

/** Rtl: pitch copy mirrors in a right-to-left layout. */
export const RtlPitch: Story = {
  args: {
    pitch: {
      destinationLabel: 'سبوتيفاي',
      subjectLine: 'أغنية جديدة',
      body: 'أغنية سينث بوب مناسبة لقوائم الليل.',
    },
  },
  decorators: [
    function RtlFrame(Story) {
      return (
        <div dir='rtl' className='w-full max-w-2xl bg-base p-4'>
          <Story />
        </div>
      );
    },
  ],
};

export const LimitReached: Story = {
  args: {
    ...LongContent.args,
    edits: {
      draft: {
        body: 'Midnight Drive. '.repeat(32),
        subjectLine: 'An edited subject',
        count: 6,
      },
    },
  },
};

export const Offline: Story = {
  args: { ...LongContent.args, toolCallId: 'synthetic-pitch' },
  beforeEach: () => {
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      if (input === '/api/chat/pitch') throw new TypeError('Offline');
      return original(input, init);
    };
    return () => {
      globalThis.fetch = original;
    };
  },
  play: async ({ canvas }) => {
    canvas.getByRole('button', { name: 'Shorter' }).click();
    await canvas.findByRole('alert');
  },
};

export const PermissionDenied: Story = {
  ...Offline,
  beforeEach: () => {
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      if (input === '/api/chat/pitch')
        return new Response(null, { status: 403 });
      return original(input, init);
    };
    return () => {
      globalThis.fetch = original;
    };
  },
};

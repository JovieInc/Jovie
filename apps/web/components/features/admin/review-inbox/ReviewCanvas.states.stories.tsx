import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, screen, userEvent, within } from 'storybook/test';
import {
  createPilotReviewCase,
  PILOT_V1_DIGEST,
} from '@/lib/ovie/review-inbox/pilot-fixture';
import { ReviewCanvas } from './ReviewCanvas';

/**
 * State coverage for the annotation canvas; the default look lives in
 * ReviewCanvas.stories.tsx.
 */
const [asset] = createPilotReviewCase().candidates;
if (!asset) throw new Error('Pilot review case has no candidate asset.');

const EMPTY_MARKS = { pins: [], strokes: [] } as const;

const PIN = {
  id: 'saved-pin-1',
  assetDigest: PILOT_V1_DIGEST,
  revision: 'v1',
  x: 0.42,
  y: 0.58,
  note: 'Tighten the hero crop',
  author: 'founder' as const,
};

const meta = {
  title: 'Features/Admin/ReviewInbox/ReviewCanvas States',
  component: ReviewCanvas,
  args: {
    asset,
    marks: EMPTY_MARKS,
    onSave: () => undefined,
  },
} satisfies Meta<typeof ReviewCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: nothing has been annotated on this revision yet. */
export const Empty: Story = {
  play: async () => {
    await expect(screen.getByText('No unsaved marks')).toBeVisible();
  },
};

/** Error: a failed save keeps the marks and offers a retry. */
export const ErrorOnSave: Story = {
  args: {
    saveLabel: 'Save marks',
    onSave: () => {
      throw new Error('save failed');
    },
  },
  play: async () => {
    const canvas = within(screen.getByTestId('review-canvas'));
    await userEvent.type(canvas.getByLabelText('Pin note'), 'Tighten crop');
    await userEvent.click(canvas.getByTestId('review-canvas-surface'));
    await userEvent.click(canvas.getByRole('button', { name: /Save/i }));
    await expect(canvas.getByText(/Not saved/)).toBeVisible();
  },
};

/** Partial: one saved pin and no strokes, so the commentary is incomplete. */
export const Partial: Story = {
  args: { marks: { pins: [PIN], strokes: [] } },
  play: async () => {
    await expect(screen.getByText(/Tighten the hero crop/)).toBeVisible();
  },
};

/** Long content: a capped note and a long comment wrap inside the form. */
export const LongContent: Story = {
  args: {
    marks: {
      pins: [
        {
          ...PIN,
          note: `${'The hero crop, safe-area inset and label spacing all need another pass. '.repeat(4)}`,
        },
      ],
      strokes: [],
    },
  },
  play: async () => {
    await expect(
      screen.getByText(/safe-area inset and label spacing/)
    ).toBeVisible();
  },
};

/** A read-only, superseded revision: marks show, drawing stays off. */
export const ReadOnlyLocked: Story = {
  args: { readOnly: true, marks: { pins: [PIN], strokes: [] } },
  play: async () => {
    await expect(screen.getByTestId('review-canvas-surface')).toBeDisabled();
  },
};

/** RTL overflow: Arabic notes and the help copy wrap at the start edge. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
  args: {
    marks: {
      pins: [
        { ...PIN, note: 'اقتطع الصورة أعلى قليلاً حتى لا تتداخل مع العنوان' },
      ],
      strokes: [],
    },
  },
  play: async () => {
    await expect(screen.getByText(/اقتطع الصورة/)).toBeVisible();
  },
};

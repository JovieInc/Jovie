import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, screen } from 'storybook/test';
import { createPilotReviewCase } from '@/lib/ovie/review-inbox/pilot-fixture';
import { ReviewInboxListView } from './ReviewInboxListView';

/**
 * State coverage for the revision list; the default look lives in
 * ReviewInboxListView.stories.tsx.
 */
const base = createPilotReviewCase();

const meta = {
  title: 'Features/Admin/ReviewInbox/ReviewInboxListView States',
  component: ReviewInboxListView,
  args: {
    pilotCase: base,
    selectedRevision: 'v1',
    onSelect: () => undefined,
  },
} satisfies Meta<typeof ReviewInboxListView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: no candidate revisions yet leaves the list and preview blank. */
export const Empty: Story = {
  args: {
    pilotCase: { ...base, candidates: [], pins: [], strokes: [], comments: [] },
  },
  play: async () => {
    await expect(screen.queryByText(/Preview ·/)).toBeNull();
  },
};

/** Long content: eight long-labelled revisions scroll without clipping. */
export const LongContent: Story = {
  args: {
    pilotCase: {
      ...base,
      candidates: Array.from({ length: 8 }, (_, index) => {
        const source = base.candidates[index % base.candidates.length];
        return {
          ...source,
          revision: `v${index + 1}`,
          label: `Candidate ${index + 1} — profile hero at 1280×720 with the safe-area inset applied`,
        };
      }),
      activeRevision: 'v8',
    },
    selectedRevision: 'v8',
  },
  play: async () => {
    await expect(screen.getByText(/Candidate 8 — profile hero/)).toBeVisible();
  },
};

/** RTL overflow: Arabic list rows keep selection and preview aligned. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
  args: {
    pilotCase: {
      ...base,
      candidates: base.candidates.map(candidate => ({
        ...candidate,
        label: 'مرشح صورة الغلاف الشخصي بالأبعاد الكاملة والهوامش الآمنة',
      })),
    },
  },
  play: async () => {
    await expect(screen.getAllByText(/مرشح صورة الغلاف/).length).toBe(2);
  },
};

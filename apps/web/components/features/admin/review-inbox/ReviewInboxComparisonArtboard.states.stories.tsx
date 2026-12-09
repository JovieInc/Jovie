import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useEffect } from 'react';
import { expect, screen } from 'storybook/test';
import { createPilotReviewCase } from '@/lib/ovie/review-inbox/pilot-fixture';
import { ReviewInboxComparisonArtboard } from './ReviewInboxComparisonArtboard';

/**
 * State coverage for the fullscreen comparison board; the default look lives
 * in ReviewInboxComparisonArtboard.stories.tsx. The board portals to the body,
 * so the RTL story sets the document direction rather than a wrapper.
 */
function withBodyDirection() {
  return function BodyDirectionDecorator(Story: () => ReactNode) {
    useEffect(() => {
      const { dir, lang } = document.body;
      document.body.dir = 'rtl';
      document.body.lang = 'ar';
      return () => {
        document.body.dir = dir;
        document.body.lang = lang;
      };
    }, []);
    return <Story />;
  };
}
const base = createPilotReviewCase();

const args = {
  activeRevision: 'v1',
  pins: [],
  open: true,
  onClose: () => undefined,
  onAddPin: () => undefined,
  draftNote: '',
  onDraftNoteChange: () => undefined,
} as const;

const meta = {
  title: 'Features/Admin/ReviewInbox/ReviewInboxComparisonArtboard States',
  component: ReviewInboxComparisonArtboard,
  args: { ...args, candidates: base.candidates },
} satisfies Meta<typeof ReviewInboxComparisonArtboard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: no candidate revisions leaves the board frame with nothing to pin. */
export const Empty: Story = {
  args: { ...args, candidates: [] },
  play: async () => {
    await expect(screen.queryByRole('figure')).toBeNull();
  },
};

/** Long content: eight wide candidates pan and zoom without clipping. */
export const LongContent: Story = {
  args: {
    ...args,
    activeRevision: 'v8',
    candidates: Array.from({ length: 8 }, (_, index) => {
      const source = base.candidates[index % base.candidates.length];
      return {
        ...source,
        revision: `v${index + 1}`,
        label: `Candidate ${index + 1} — 1280×720 profile hero with safe-area inset`,
      };
    }),
    draftNote: 'Tighten the crop and re-check every pin before accepting v8',
  },
  play: async () => {
    await expect(
      screen.getByText(/Candidate 8 — 1280×720 profile hero/)
    ).toBeVisible();
  },
};

/** RTL overflow: Arabic chrome keeps captions and the pin input readable. */
export const RtlOverflow: Story = {
  decorators: [withBodyDirection()],
  args: {
    ...args,
    candidates: base.candidates.map(candidate => ({
      ...candidate,
      label: 'مرشح صورة الغلاف الشخصي بالأبعاد الكاملة',
    })),
    draftNote: 'اقتطع الصورة أعلى قليلاً',
  },
  play: async () => {
    await expect(
      screen.getByDisplayValue('اقتطع الصورة أعلى قليلاً')
    ).toBeVisible();
  },
};

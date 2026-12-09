import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { createPilotReviewCase } from '@/lib/ovie/review-inbox/pilot-fixture';
import { ReviewInboxEditorialView } from './ReviewInboxEditorialView';

/**
 * State coverage for one editorial decision; the default look lives in
 * ReviewInboxEditorialView.stories.tsx.
 */
const base = createPilotReviewCase();

const meta = {
  title: 'Features/Admin/ReviewInbox/ReviewInboxEditorialView States',
  component: ReviewInboxEditorialView,
  args: {
    pilotCase: base,
    busy: false,
    onRequestChanges: () => undefined,
    onAcceptV2: () => undefined,
  },
} satisfies Meta<typeof ReviewInboxEditorialView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: a case with no pins, comments or stored receipt offers the decision. */
export const Empty: Story = {
  args: {
    pilotCase: { ...base, pins: [], comments: [], privateLibraryReceipt: null },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('button', { name: 'Request Changes' })
    ).toBeEnabled();
  },
};

/** Long content: a long subject, recommendation and full pin column wrap. */
export const LongContent: Story = {
  args: {
    pilotCase: {
      ...base,
      title:
        'Profile hero photo with a deliberately long subject line that must wrap, never overflow the editorial card',
      recommendation:
        'Accept v2 after confirming every pin about the hero crop, the safe-area inset, the mobile fold and the perceived sharpness was addressed on the new revision before the founder signs off.',
      pins: Array.from({ length: 6 }, (_, index) => ({
        id: `pin-long-${index}`,
        assetDigest: base.candidates[0]?.contentDigest ?? '',
        revision: 'v1',
        x: 0.2 + index * 0.1,
        y: 0.3,
        note: `Pin ${index + 1}: tighten the crop so the shoulder line does not collide with the title block.`,
        author: 'founder' as const,
      })),
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/shoulder line/)
    ).toBeVisible();
  },
};

/** Permission denied: an accepted, stored case offers no action at all. */
export const PermissionDeniedStored: Story = {
  args: {
    pilotCase: {
      ...base,
      lifecycle: 'accepted',
      activeRevision: 'v2',
      acceptedRevision: 'v2',
      privateLibraryReceipt: 'library/prod/profile-hero/v2',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByRole('button', { name: 'Request Changes' })
    ).toBeNull();
    await expect(
      canvas.getByText(/library\/prod\/profile-hero\/v2/)
    ).toBeVisible();
  },
};

/** RTL overflow: Arabic copy keeps the pins and actions at the start edge. */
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
      title: 'صورة الغلاف الشخصي مع عنوان طويل يجب أن يلتف داخل البطاقة',
      recommendation:
        'اقبل النسخة الثانية بعد التأكد من معالجة كل الملاحظات حول الاقتصاص والهوامش الآمنة على الشاشة الصغيرة.',
    },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/الاقتصاص/)).toBeVisible();
  },
};

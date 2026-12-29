import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
  rejectEvent,
  undoRejectEvent,
} from '@/.storybook/composer-catalog-actions-mock';
import meta, {
  PartialSuggestionRead,
} from './OpportunityInboxPageClient.stories';

const inbox = PartialSuggestionRead.args?.inbox;
const tourDates = inbox?.tourDates;
if (!inbox || !tourDates) {
  throw new Error('Tour-date recovery requires the Inbox fixture with dates');
}

const pathname = '/app';
const recoveryMeta = {
  ...meta,
  title: 'Dashboard/Opportunity Inbox/Tour Date Recovery',
  parameters: {
    ...meta.parameters,
    nextjs: { appDirectory: true, navigation: { pathname } },
  },
  args: {
    ...PartialSuggestionRead.args,
    inbox: {
      ...inbox,
      availability: {
        suggestedActions: 'available',
        tourDates: 'available',
      },
    },
  },
  beforeEach: () => {
    // The feedback provider hides toasts on public profiles such as /test.
    const { dataset } = document.documentElement;
    const previous = dataset.storyPathname;
    dataset.storyPathname = pathname;
    rejectEvent.mockReset().mockResolvedValue({ ok: true });
    undoRejectEvent.mockReset().mockResolvedValue({ ok: true });
    return () => {
      if (previous === undefined) delete dataset.storyPathname;
      else dataset.storyPathname = previous;
      rejectEvent.mockReset();
      undoRejectEvent.mockReset();
    };
  },
} satisfies Meta<typeof meta.component>;

export default recoveryMeta;
type Story = StoryObj<typeof recoveryMeta>;

export const Pending: Story = {};

export const RestoreFailure: Story = {
  args: {
    inbox: {
      ...recoveryMeta.args.inbox,
      tourDates: {
        ...tourDates,
        pending: tourDates.pending.map(item => ({
          ...item,
          title:
            'أمسية موسيقية في الجولة العالمية للاحتفال بإطلاق الألبوم الجديد بمشاركة ضيوف مميزين من مدن مختلفة في الحفل الختامي',
          venueName:
            'مسرح المدينة للفنون والموسيقى والعروض الحية في المركز الثقافي الدولي',
        })),
      },
    },
  },
  beforeEach: () => {
    const cleanup = recoveryMeta.beforeEach();
    undoRejectEvent.mockRejectedValueOnce(new Error('Fixture restore failed'));
    return cleanup;
  },
};

async function tabTo(target: HTMLElement) {
  for (let step = 0; step < 35 && document.activeElement !== target; step++) {
    await userEvent.tab();
  }
  await expect(target).toHaveFocus();
}

// Server-action transport is the only mocked boundary. The real PageClient,
// mutation hook and canonical Sonner provider exercise the shared inverse.
export const KeyboardUndo: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const screen = within(document.body);
    const reject = await canvas.findByRole('button', {
      name: 'Reject Tour Date',
    });
    await tabTo(reject);
    await userEvent.keyboard('{Enter}');
    await screen.findByText(
      'Tour date rejected — moved to your rejected list.'
    );
    const toast = document.querySelector<HTMLElement>('[data-sonner-toast]');
    if (!toast) throw new Error('Expected rejection feedback');
    const undo = await within(toast).findByRole('button', { name: 'Undo' });
    await waitFor(() => expect(undo).toBeVisible());
    // Storybook's synthetic Tab does not reproduce Sonner's native focus
    // traversal. Position keyboard focus here; Chromium covers native Tab.
    undo.focus();
    await expect(undo).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await waitFor(async () => {
      await expect(canvas.getAllByTestId('tour-date-row-date-1')).toHaveLength(
        1
      );
      await expect(
        canvas.queryByTestId('opportunity-inbox-rejected-tour-dates')
      ).not.toBeInTheDocument();
      await expect(
        canvas.getByRole('button', { name: 'Confirm Tour Date' })
      ).toHaveFocus();
    });
    await expect(rejectEvent).toHaveBeenCalledTimes(1);
    await expect(rejectEvent).toHaveBeenCalledWith('date-1');
    await expect(undoRejectEvent).toHaveBeenCalledTimes(1);
    await expect(undoRejectEvent).toHaveBeenCalledWith('date-1');
  },
};

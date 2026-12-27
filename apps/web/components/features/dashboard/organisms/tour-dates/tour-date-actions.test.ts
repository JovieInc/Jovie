import { describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { openChatWithDraft } from '@/lib/chat/open-chat-with-prompt';
import { consumeTaskDraft } from '../../tasks/task-draft';
import { buildTourDateActions } from './tour-date-actions';

vi.mock('@/lib/chat/open-chat-with-prompt', () => ({
  openChatWithDraft: vi.fn(() => true),
}));
vi.mock('@/lib/queries/cache-isolation', () => ({
  getCacheScope: () => ({ profileId: 'example' }),
}));

const show = {
  id: 'fixture',
  title: 'Lumen Hall',
  timezone: 'UTC',
  startDate: '2099-10-14',
  ticketUrl: null,
  confirmationStatus: 'confirmed',
} as const;
const router = { push: vi.fn() };
const handlers = {
  router,
  onAddTicket: vi.fn(),
  onEdit: vi.fn(),
  onDelete: vi.fn(),
  onReview: vi.fn(),
};
describe('show actions', () => {
  it.each([
    [
      'confirmed',
      null,
      '2099-10-14',
      ['Add Ticket Link…', 'Ask Jovie', 'Add Task…', 'Edit…', '|', 'Remove…'],
    ],
    [
      'confirmed',
      'https://example.org',
      '2099-10-14',
      [
        'Copy Ticket Link',
        'Open Ticket Page',
        'Ask Jovie',
        'Add Task…',
        'Edit…',
        '|',
        'Remove…',
      ],
    ],
    [
      'pending',
      null,
      '2099-10-14',
      ['Add Ticket Link…', 'Ask Jovie', 'Add Task…', 'Confirm', '|', 'Reject'],
    ],
    ['rejected', null, '2099-10-14', ['Add Task…', 'Undo Reject']],
    ['confirmed', null, '2001-01-01', ['Add Task…', 'Edit…', '|', 'Remove…']],
    [
      'pending',
      'https://example.org',
      '2001-01-01',
      [
        'Copy Ticket Link',
        'Open Ticket Page',
        'Add Task…',
        'Confirm',
        '|',
        'Reject',
      ],
    ],
  ] as const)(
    'offers applicable actions for %s, %s on %s',
    (confirmationStatus, ticketUrl, startDate, expected) => {
      const items = buildTourDateActions(
        { ...show, confirmationStatus, ticketUrl, startDate },
        handlers
      );
      expect(items.map(item => ('label' in item ? item.label : '|'))).toEqual(
        expected
      );
    }
  );
  it('hands off editable drafts only', () => {
    const items = buildTourDateActions(show, handlers);
    const ask = items[1];
    const add = items[2];
    if (!ask || !('items' in ask) || !add || !('onClick' in add))
      throw new Error('Missing actions');
    const draft = ask.items[0];
    if (!draft || !('onClick' in draft)) throw new Error('Missing draft');
    draft.onClick();
    expect(openChatWithDraft).toHaveBeenCalledWith(
      expect.stringContaining('@event:fixture[Lumen Hall]'),
      router
    );
    add.onClick();
    expect(router.push).toHaveBeenCalledWith(APP_ROUTES.TASKS);
    expect(consumeTaskDraft('example')).toEqual('Lumen Hall (2099-10-14)');
    expect(consumeTaskDraft('example')).toBeNull();
  });
});

import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  draftedBeforeChecks,
  heldPost,
  textDraft,
  unconfirmedText,
} from '@/components/features/opportunity-inbox/release-draft-inbox-fixtures';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ApprovalBar } from './ApprovalBar';
import { type Approval, actionableDrafts } from './approval';

import { first } from './fixtures/reviews';

function setup(items: Approval[], save = vi.fn().mockResolvedValue(undefined)) {
  function Harness() {
    const [queue, setQueue] = useState(items);
    return (
      <ApprovalBar
        items={queue}
        onDecision={async (item, choice, reason) => {
          await save(item, choice, reason);
          setQueue(rows => rows.filter(row => row.id !== item.id));
        }}
      >
        <input aria-label='Ask' />
      </ApprovalBar>
    );
  }
  render(<Harness />);
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
}

const advance = (ms = 4000) => act(() => vi.advanceTimersByTimeAsync(ms));
describe('Approval takeover', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  it('holds the decision until the ring empties and reverses Undo', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    vi.useRealTimers();
    vi.useFakeTimers();
    setup([first], save);
    fireEvent.click(screen.getByText('Approve'));
    await advance(3999);
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Undo'));
    await advance(300);
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Reject'));
    await advance(3999);
    expect(save).not.toHaveBeenCalled();
    await advance(1);
    expect(save).toHaveBeenCalledExactlyOnceWith(first, 'reject', '');
  });
  it('holds until the last decision, earliest first, with no dismissal', async () => {
    const user = setup([
      { ...first, id: 'last', name: 'Last', deadline: undefined },
      { ...first, id: 'middle', name: 'Middle', deadline: 2, show: true },
      first,
    ]);
    expect(screen.getByText(/^1 of 3/)).toBeVisible();
    expect(screen.getAllByRole('button')).toHaveLength(3);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox')).toBeNull();
    await user.click(
      screen.getByRole('button', { name: 'Approve North Window' })
    );
    await advance();
    expect(screen.getByText(/^1 of 2/)).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Confirm Middle' })
    ).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Reject Middle' }));
    await advance();
    expect(screen.queryByRole('textbox')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Approve Last' }));
    await advance();
    expect(screen.getByRole('textbox')).toBeVisible();
  });
  it('borrows the slot for one question without consuming the approval', async () => {
    const user = setup([first]);
    await user.click(screen.getByRole('button', { name: 'Ask Jovie' }));
    expect(screen.getByRole('textbox')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.getByText(first.name)).toBeVisible();
  });
  it('announces the full title, tooltip and keyboard actions', async () => {
    const name = 'North Window '.repeat(14).trim();
    const save = vi.fn().mockResolvedValue(undefined);
    const user = setup([{ ...first, name }], save);
    expect(screen.getByTitle(name)).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(
      `Approval waiting: ${name}. ${first.detail}`
    );
    for (const label of ['Ask Jovie', `Reject ${name}`, `Approve ${name}`]) {
      await user.tab();
      expect(screen.getByRole('button', { name: label })).toHaveFocus();
    }
    await user.keyboard('{Enter}');
    await advance();
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ name }),
      'approve',
      ''
    );
  });
  it.each(['Reject', 'Approve'])(
    'locks during %s and retries that decision on failure',
    async label => {
      const pending = Promise.withResolvers<void>();
      const save = vi
        .fn()
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValue(undefined);
      const user = setup([first], save);
      const pressed = screen.getByRole('button', {
        name: `${label} North Window`,
      });
      await user.click(pressed);
      await advance();
      expect(pressed).toHaveAttribute('aria-busy', 'true');
      for (const button of screen.getAllByRole('button'))
        expect(button).toBeDisabled();
      await act(async () => {
        pending.reject(new Error('offline'));
      });
      expect(screen.getByText('Couldn’t save')).toBeVisible();
      expect(screen.queryByRole('textbox')).toBeNull();
      await user.click(screen.getByRole('button', { name: /Try again/ }));
      await advance();
      expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
      expect(screen.getByRole('textbox')).toBeVisible();
    }
  );
});

it('keeps the YouTube rejection reason across queue updates', async () => {
  const user = userEvent.setup();
  const video: Approval = { ...first, kind: 'youtube' };
  const save = vi.fn().mockResolvedValue(undefined);
  const bar = (items: Approval[]) => (
    <ApprovalBar items={items} onDecision={save}>
      Ask
    </ApprovalBar>
  );
  const view = render(bar([video]));
  await expectNoA11yViolations(view.container);
  await user.click(screen.getByRole('button', { name: 'Reject North Window' }));
  const input = screen.getByRole('textbox', { name: 'Reason' });
  await user.type(input, 'Different recording');
  view.rerender(bar([video, { ...first, id: 'more', deadline: 2 }]));
  expect(input).toHaveFocus();
  expect(input).toHaveValue('Different recording');
  await user.tab();
  expect(input).toHaveValue('Different recording');
  await user.keyboard('{Escape}');
  expect(save).not.toHaveBeenCalled();
});

it('never offers a decision for a non-actionable item or a copy-only draft', () => {
  const drafts = actionableDrafts([
    { ...heldPost, payload: { ...heldPost.payload, hold: null } },
    { ...textDraft, payload: { ...textDraft.payload, approxRecipients: 0 } },
    { ...textDraft, payload: { ...textDraft.payload, approxRecipients: null } },
    draftedBeforeChecks,
    unconfirmedText,
  ]);
  setup([{ ...first, actionable: false }, ...drafts]);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Ask' })).toBeVisible();
  expect(actionableDrafts([textDraft])).toMatchObject([
    { id: textDraft.id, sms: true },
  ]);
});

it('keeps the current task until the swipe undo window expires', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('innerWidth', 390);
  try {
    const save = vi.fn().mockResolvedValue(undefined);
    setup(
      [first, { ...first, id: 'second', name: 'Second', deadline: 2 }],
      save
    );
    const target = screen.getByTitle(first.name);
    const point = (clientX: number) => [{ clientX, clientY: 600 }];
    fireEvent.touchStart(target, { touches: point(100) });
    fireEvent.touchMove(target, { touches: point(220) });
    fireEvent.touchEnd(target, { changedTouches: point(220) });
    await act(() => vi.advanceTimersByTimeAsync(3999));
    expect(screen.getByText('Undo')).toBeVisible();
    expect(screen.queryByTitle('Second')).toBeNull();
    expect(save).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(save).toHaveBeenCalledExactlyOnceWith(first, 'approve', '');
    expect(screen.getByTitle('Second')).toBeVisible();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

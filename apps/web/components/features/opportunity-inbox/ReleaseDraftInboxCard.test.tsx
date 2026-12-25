import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ReleaseDraftHoldCode,
  ReleaseDraftInboxItem,
} from '@/lib/approvals/release-draft-item';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReleaseDraftInboxCard } from './ReleaseDraftInboxCard';

const hoisted = vi.hoisted(() => ({
  refresh: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: hoisted.refresh }),
}));
vi.mock('@/components/feedback', () => ({
  toast: { success: hoisted.success, error: hoisted.error },
}));

const ITEM_ID = '00000000-0000-4000-8000-000000000101';
const REVISION = 'a'.repeat(32);

function item(
  overrides: Partial<ReleaseDraftInboxItem['payload']> = {}
): ReleaseDraftInboxItem {
  return {
    id: ITEM_ID,
    revision: REVISION,
    title: 'Text your fans about "Fixture Song"?',
    facts: ['Goes to about 42 fans who agreed to get texts.'],
    payload: {
      runId: 'run-1',
      draftId: 'sms-1',
      releaseTitle: 'Fixture Song',
      channel: 'sms',
      platform: 'sms',
      body: 'Fixture Song is out now. Listen: https://jov.ie/l/fixture',
      approxRecipients: 42,
      hold: null,
      editHref: '/app/releases',
      ...overrides,
    },
    send: null,
  };
}

function held(code: ReleaseDraftHoldCode) {
  return item({
    hold: {
      code,
      reason: `Reason for ${code}. Nothing was sent.`,
      checkedAt: '2026-12-28T11:00:00.000Z',
      source: 'approval',
    },
  });
}

function respond(status: number, body: unknown) {
  return vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
}

function buttonNames(container: HTMLElement) {
  return Array.from(
    container.querySelectorAll('article button, article a'),
    element => element.textContent
  );
}

describe('ReleaseDraftInboxCard', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('shows the full text, channel and approximate audience, and no hold', async () => {
    const { container } = render(<ReleaseDraftInboxCard item={item()} />);
    expect(screen.getByText('Fan text')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Fixture Song is out now. Listen: https://jov.ie/l/fixture'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText('Goes to about 42 fans who agreed to get texts.')
    ).toBeInTheDocument();
    expect(screen.queryByTestId('release-draft-hold')).toBeNull();
    expect(buttonNames(container)).toEqual([
      'Approve',
      'Edit In Releases',
      'Reject',
    ]);
    await expectNoA11yViolations(container);
  });

  it.each([
    ['link-broken', ['Try Again', 'Edit In Releases', 'Reject']],
    ['link-unchecked', ['Try Again', 'Edit In Releases', 'Reject']],
    ['timing-out-of-date', ['Reject', 'Edit In Releases', 'Try Again']],
    ['release-missing', ['Reject', 'Edit In Releases', 'Try Again']],
    ['drafted-before-checks', ['Reject']],
  ] as const)('shows the %s reason and its steps', async (code, steps) => {
    const { container } = render(<ReleaseDraftInboxCard item={held(code)} />);
    expect(screen.getByTestId('release-draft-hold')).toHaveTextContent(
      `Held. Reason for ${code}. Nothing was sent.`
    );
    expect(buttonNames(container)).toEqual(steps);
    await expectNoA11yViolations(container);
  });

  it('asks before sending a fan text and sends the confirmation', async () => {
    const user = userEvent.setup();
    const fetchMock = respond(200, { action: 'accept', duplicate: false });
    render(<ReleaseDraftInboxCard item={item()} />);

    await user.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Send this text to your fans?');
    expect(dialog).toHaveTextContent('about 42 fans');
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Send Text' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`/api/approvals/${ITEM_ID}/decision`);
    expect(JSON.parse(String(init?.body))).toEqual({
      decision: 'accept',
      revision: REVISION,
      content: { confirm: 'send' },
    });
    await waitFor(() => expect(hoisted.refresh).toHaveBeenCalled());
  });

  it('sends nothing when the artist backs out of the text', async () => {
    const user = userEvent.setup();
    const fetchMock = respond(200, {});
    render(<ReleaseDraftInboxCard item={item()} />);
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await user.click(screen.getByRole('button', { name: 'Not Yet' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('approves a social post without a send step', async () => {
    const user = userEvent.setup();
    const fetchMock = respond(200, { action: 'accept', duplicate: false });
    render(
      <ReleaseDraftInboxCard
        item={item({
          channel: 'social_post',
          platform: 'instagram',
          approxRecipients: null,
        })}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)).content).toBe(
      null
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('tells the artist why a retry was held and refreshes', async () => {
    const user = userEvent.setup();
    respond(409, {
      error: 'approval_held',
      reason: 'The release link is broken.',
    });
    render(
      <ReleaseDraftInboxCard
        item={{
          ...held('link-broken'),
          payload: {
            ...held('link-broken').payload,
            channel: 'social_post',
            platform: 'tiktok',
          },
        }}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Try Again' }));
    await waitFor(() =>
      expect(hoisted.error).toHaveBeenCalledWith(
        'Nothing was sent. The release link is broken.'
      )
    );
    expect(hoisted.refresh).toHaveBeenCalled();
  });

  it('rejects without a confirm step', async () => {
    const user = userEvent.setup();
    const fetchMock = respond(200, { action: 'decline', duplicate: false });
    render(<ReleaseDraftInboxCard item={held('drafted-before-checks')} />);
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() =>
      expect(hoisted.success).toHaveBeenCalledWith('Draft rejected.')
    );
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({
      decision: 'decline',
      revision: REVISION,
      content: null,
    });
  });

  it.each([
    [
      { kind: 'unconfirmed' },
      'Sending started. Some texts may have gone out, so it will not be sent again.',
    ],
    [{ kind: 'sent', sent: 1212 }, 'Sent to 1,212 fans.'],
    [
      { kind: 'stopped', sent: 1, attempted: 40 },
      'Sending stopped after 1 fan of 40. It will not be sent again from here.',
    ],
  ] as const)(
    'shows an answered send as %o with no steps',
    async (send, text) => {
      const { container } = render(
        <ReleaseDraftInboxCard item={{ ...item(), send }} />
      );
      expect(screen.getByTestId('release-draft-send')).toHaveTextContent(text);
      expect(buttonNames(container)).toEqual([]);
      await expectNoA11yViolations(container);
    }
  );

  it.each([
    ['a server error', () => respond(504, {})],
    [
      'a dropped connection',
      () =>
        vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch')),
    ],
  ])('never offers a retry after %s on a fan text', async (_label, mock) => {
    const user = userEvent.setup();
    const fetchMock = mock();
    const { container } = render(<ReleaseDraftInboxCard item={item()} />);
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await user.click(screen.getByRole('button', { name: 'Send Text' }));
    await waitFor(() =>
      expect(screen.getByTestId('release-draft-send')).toHaveTextContent(
        'Sending started. Some texts may have gone out'
      )
    );
    expect(buttonNames(container)).toEqual([]);
    expect(hoisted.error).toHaveBeenCalledWith(
      'This text may still be sending. It goes out once, so there is no need to approve it again.'
    );
    expect(hoisted.error).not.toHaveBeenCalledWith(
      "Couldn't save your answer. Try again."
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows a send with no recorded result plainly, never as nothing sent', async () => {
    const { container } = render(
      <ReleaseDraftInboxCard item={held('send-unconfirmed')} />
    );
    expect(screen.getByTestId('release-draft-send')).toHaveTextContent(
      'Sending started. Some texts may have gone out, so it will not be sent again.'
    );
    expect(screen.queryByTestId('release-draft-hold')).toBeNull();
    expect(container).not.toHaveTextContent('Nothing was sent');
    expect(buttonNames(container)).toEqual([]);
    await expectNoA11yViolations(container);
  });

  it('says sending started after a fan text approve', async () => {
    const user = userEvent.setup();
    respond(200, { action: 'accept', duplicate: false });
    render(<ReleaseDraftInboxCard item={item()} />);
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await user.click(screen.getByRole('button', { name: 'Send Text' }));
    await waitFor(() =>
      expect(hoisted.success).toHaveBeenCalledWith('Approved. Sending started.')
    );
  });
});

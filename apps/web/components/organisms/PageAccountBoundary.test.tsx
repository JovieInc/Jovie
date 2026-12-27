import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PAGE_ACCOUNT_HEADER,
  PAGE_ARTIST_HEADER,
} from '@/lib/auth/page-account-contract';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  user: null as { id: string } | null,
  send: vi.fn(),
}));
vi.mock('@/lib/auth/client', () => ({
  authClient: { getSession: mocks.getSession },
}));
vi.mock('@/hooks/useJovieAuth', () => ({
  useUserSafe: () => ({ user: mocks.user }),
}));

async function openTab(artistId: string | null = 'artist-1') {
  vi.resetModules();
  window.fetch = mocks.send;
  const { PageAccountBoundary, PageArtist } = await import(
    './PageAccountBoundary'
  );
  const tab = (artist: string | null) => (
    <PageAccountBoundary accountId='account-a' sessionUserId='user-a'>
      <PageArtist artistId={artist} />
      <p>Private to A</p>
      <input aria-label='Task' />
    </PageAccountBoundary>
  );
  const view = render(tab(artistId));
  return {
    setArtist: (artist: string | null) => view.rerender(tab(artist)),
    close: () => view.rerender(<p>Signed out</p>),
    reopen: () => view.rerender(tab(artistId)),
    openFor: (accountId: string) =>
      view.rerender(
        <PageAccountBoundary accountId={accountId} sessionUserId='user-b'>
          <p>Private to B</p>
        </PageAccountBoundary>
      ),
  };
}

const sendAction = () =>
  window.fetch('/app/tasks', {
    method: 'POST',
    headers: { 'next-action': 'action-id' },
  });

const refusal = (reason: string) =>
  new Response(`1:E{"digest":"JOVIE_PAGE_ACCOUNT;${reason}"}`, { status: 500 });

async function expectNoTypedText() {
  const { getPageAccountChange } = await import(
    '@/lib/auth/page-account.client'
  );
  expect(getPageAccountChange()).not.toBeNull();
  expect(JSON.stringify(getPageAccountChange())).not.toContain('Unsaved words');
  expect(screen.queryByRole('button', { name: /Copy/ })).toBeNull();
}

const typeText = () =>
  fireEvent.input(screen.getByLabelText('Task'), {
    target: { value: 'Unsaved words' },
  });

describe('PageAccountBoundary', () => {
  beforeEach(() => {
    mocks.user = null;
    mocks.getSession.mockReset();
    mocks.send.mockReset().mockImplementation(async () => new Response('ok'));
  });

  it('says which account and artist each write came from', async () => {
    const tab = await openTab(null);
    await sendAction();
    let sent = new Headers(mocks.send.mock.calls[0][1].headers);
    expect(sent.get(PAGE_ACCOUNT_HEADER)).toBe('account-a');
    expect(sent.has(PAGE_ARTIST_HEADER)).toBe(false);
    expect(sent.get('next-action')).toBe('action-id');

    tab.setArtist('first-artist');
    await sendAction();
    sent = new Headers(mocks.send.mock.calls[1][1].headers);
    expect(sent.get(PAGE_ARTIST_HEADER)).toBe('first-artist');
  });

  it('never sends the account to another site or on a read', async () => {
    await openTab();
    await window.fetch('https://example.com/upload', { method: 'POST' });
    await window.fetch('/api/releases');
    for (const [, init] of mocks.send.mock.calls) {
      expect(new Headers(init?.headers).has(PAGE_ACCOUNT_HEADER)).toBe(false);
    }
  });

  it('clears the page on focus when someone else has signed in', async () => {
    await openTab();
    typeText();
    mocks.getSession.mockResolvedValue({ data: { user: { id: 'user-b' } } });
    fireEvent.focus(window);

    expect(
      await screen.findByText("You're signed in to a different account")
    ).toBeVisible();
    expect(screen.queryByText('Private to A')).toBeNull();
    await expectNoTypedText();
  });

  it.each([
    ['the same person signs in again', { data: { user: { id: 'user-a' } } }],
    ['the session cannot be read', { data: null }],
  ])('keeps the page when %s', async (_, session) => {
    await openTab();
    mocks.getSession.mockResolvedValue(session);
    fireEvent.focus(window);
    await waitFor(() => expect(mocks.getSession).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.getByText('Private to A')).toBeVisible();
  });

  it.each([
    ['account-changed', "You're signed in to a different account"],
    ['artist-changed', 'You switched artists'],
    ['page-account-missing', 'This page is out of date'],
  ])('explains a write refused with %s', async (reason, title) => {
    await openTab();
    mocks.send.mockResolvedValueOnce(refusal(reason));
    await act(async () => {
      await sendAction();
    });
    expect(screen.getByRole('heading', { name: title })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent("wasn't saved");
    expect(screen.queryByText('Private to A')).toBeNull();
  });

  it('drops typed text when sign-out removes the page before the switch', async () => {
    const tab = await openTab();
    typeText();
    tab.close();
    mocks.user = { id: 'user-b' };
    tab.reopen();
    await expectNoTypedText();
    expect(screen.queryByText('Private to A')).toBeNull();
  });

  it.each(['account-changed', 'page-account-missing'])(
    'drops typed text when a write is refused with %s',
    async reason => {
      await openTab();
      typeText();
      mocks.send.mockResolvedValueOnce(refusal(reason));
      await act(async () => {
        await sendAction();
      });
      await expectNoTypedText();
    }
  );

  it('offers typed text after an artist change until someone else signs in', async () => {
    await openTab();
    typeText();
    mocks.send.mockResolvedValueOnce(refusal('artist-changed'));
    await act(async () => {
      await sendAction();
    });
    expect(
      screen.getByRole('button', { name: 'Copy Unsaved Text' })
    ).toBeVisible();

    mocks.getSession.mockResolvedValue({ data: { user: { id: 'user-b' } } });
    fireEvent.focus(window);
    expect(
      await screen.findByText("You're signed in to a different account")
    ).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent("wasn't saved");
    await expectNoTypedText();
  });

  it('opens normally after signing in to another account in this tab', async () => {
    const tab = await openTab();
    tab.close();
    mocks.user = { id: 'user-b' };
    tab.openFor('account-b');
    expect(screen.getByText('Private to B')).toBeVisible();
    await sendAction();
    const sent = new Headers(mocks.send.mock.calls[0][1].headers);
    expect(sent.get(PAGE_ACCOUNT_HEADER)).toBe('account-b');
    expect(sent.has(PAGE_ARTIST_HEADER)).toBe(false);
  });

  it('leaves an unrelated failed write alone', async () => {
    await openTab();
    mocks.send.mockResolvedValueOnce(
      new Response('1:E{"digest":"42"}', { status: 500 })
    );
    await act(async () => {
      await sendAction();
    });
    expect(screen.getByText('Private to A')).toBeVisible();
  });

  it.each([
    { reason: 'account-changed', refused: true },
    { reason: 'artist-changed', refused: true, unsavedText: 'Unsaved words' },
    { reason: 'page-account-missing', refused: true },
  ] as const)('is accessible when it explains $reason', async change => {
    const { PageAccountNotice } = await import('./PageAccountBoundary');
    const { container } = render(<PageAccountNotice change={change} />);
    await expectNoA11yViolations(container);
  });

  it('copies the typed text, and says so when the browser blocks it', async () => {
    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new Error('blocked'))
      .mockResolvedValueOnce(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const { PageAccountNotice } = await import('./PageAccountBoundary');
    render(
      <PageAccountNotice
        change={{
          reason: 'artist-changed',
          refused: true,
          unsavedText: 'Unsaved words',
        }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copy Unsaved Text' }));
    fireEvent.click(
      await screen.findByRole('button', { name: "Couldn't Copy. Try Again" })
    );
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible();
    expect(writeText).toHaveBeenLastCalledWith('Unsaved words');
    vi.unstubAllGlobals();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { ProfilePublicationPanel } from './ProfilePublicationPanel';

const profileId = '19b41cb7-0593-41b4-8377-dd504abbe688';
const username = 'avery-stone';

function renderPanel(isPublic = false) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ProfilePublicationPanel
        profileId={profileId}
        username={username}
        isPublic={isPublic}
      />
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function ownerResponse(isPublic = true) {
  return Response.json({
    profile: { id: profileId, username, isPublic },
  });
}

it('publishes only on explicit keyboard activation, then verifies the public URL', async () => {
  const mutation = Promise.withResolvers<Response>();
  const readback = Promise.withResolvers<Response>();
  const fetch = vi
    .fn()
    .mockReturnValueOnce(mutation.promise)
    .mockReturnValueOnce(readback.promise)
    .mockImplementation(() => Response.json({ published: true }));
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  const view = renderPanel();
  const action = screen.getByRole('button', { name: 'Publish Profile' });
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();

  await user.tab();
  expect(action).toHaveFocus();
  await user.keyboard('{Enter}{Enter}');
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  const [path, init] = fetch.mock.calls[0];
  expect(path).toBe('/api/dashboard/profile');
  expect(init.method).toBe('PUT');
  expect(JSON.parse(init.body)).toEqual({
    profileId,
    updates: { isPublic: true },
  });
  expect(action).toHaveAccessibleName('Publishing…');
  expect(action).toHaveFocus();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();

  mutation.resolve(ownerResponse());
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls[1][0]).toBe(
    `/api/profile-publication?username=${username}`
  );
  expect(fetch.mock.calls[1][1].cache).toBe('no-store');
  expect(action).toHaveAccessibleName('Checking…');
  expect(screen.queryByRole('link')).not.toBeInTheDocument();

  readback.resolve(Response.json({ published: true }));
  const link = await screen.findByRole('link', { name: 'Open Public Profile' });
  expect(link).toHaveAttribute('href', `/${username}`);
  expect(link).toHaveFocus();
  expect(screen.getByRole('status')).toHaveTextContent('Visitors can open');

  view.unmount();
  renderPanel(true);
  expect(
    await screen.findByRole('link', { name: 'Open Public Profile' })
  ).toHaveAttribute('href', `/${username}`);
  expect(
    fetch.mock.calls.filter(([, request]) => request.method === 'PUT')
  ).toHaveLength(1);
});

it('checks again without republishing after an inconclusive readback', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(ownerResponse())
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ published: false }));
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  renderPanel();

  await user.click(screen.getByRole('button', { name: 'Publish Profile' }));
  const check = await screen.findByRole('button', {
    name: 'Check Publication',
  });
  expect(screen.getByRole('status')).toHaveTextContent('couldn’t confirm');
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  await user.click(check);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(
    fetch.mock.calls.filter(([, request]) => request.method === 'PUT')
  ).toHaveLength(1);
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

it('keeps a rejected publication out of readback and sharing', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({}, { status: 403 }));
  vi.stubGlobal('fetch', fetch);
  renderPanel();
  const action = screen.getByRole('button', { name: 'Publish Profile' });
  await userEvent.click(action);

  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent('couldn’t publish')
  );
  expect(fetch).toHaveBeenCalledOnce();
  expect(action).toHaveAccessibleName('Publish Profile');
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

it('does not confirm a write response from a different profile', async () => {
  const fetch = vi.fn().mockResolvedValue(
    Response.json({
      profile: { id: 'another-owner', username, isPublic: true },
    })
  );
  vi.stubGlobal('fetch', fetch);
  renderPanel();

  await userEvent.click(
    screen.getByRole('button', { name: 'Publish Profile' })
  );

  expect(
    await screen.findByRole('button', { name: 'Check Publication' })
  ).toBeVisible();
  expect(fetch).toHaveBeenCalledOnce();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

it('reopens a public profile using only a no-store readback', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ published: true }));
  vi.stubGlobal('fetch', fetch);
  renderPanel(true);

  const link = await screen.findByRole('link', { name: 'Open Public Profile' });
  expect(link).toHaveAttribute('href', `/${username}`);
  expect(link).not.toHaveFocus();
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    `/api/profile-publication?username=${username}`,
    expect.objectContaining({ cache: 'no-store', credentials: 'omit' })
  );
});

it('copies independently, cancels without writing, and withdraws only after confirmation', async () => {
  const write = Promise.withResolvers<Response>();
  const readback = Promise.withResolvers<Response>();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ published: true }))
    .mockReturnValueOnce(write.promise)
    .mockReturnValueOnce(readback.promise);
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  renderPanel(true);

  await user.click(
    await screen.findByRole('button', { name: 'Copy Profile Link' })
  );
  expect(await navigator.clipboard.readText()).toBe(
    `${location.origin}/${username}`
  );
  expect(fetch).toHaveBeenCalledOnce();
  const withdraw = screen.getByRole('button', { name: 'Withdraw Profile' });
  await user.click(withdraw);
  const dialog = await screen.findByRole('alertdialog', {
    name: 'Withdraw your profile?',
  });
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(withdraw).toHaveFocus());
  expect(fetch).toHaveBeenCalledOnce();

  await user.keyboard('{Enter}');
  await user.tab();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls[1][0]).toBe('/api/dashboard/profile');
  expect(fetch.mock.calls[1][1].method).toBe('PUT');
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
    profileId,
    updates: { isPublic: false },
  });
  expect(screen.getByRole('status')).toHaveTextContent(
    'Withdrawing your profile'
  );
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  write.resolve(ownerResponse(false));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(fetch.mock.calls[2][1]).toEqual(
    expect.objectContaining({
      credentials: 'omit',
      cache: 'no-store',
    })
  );
  readback.resolve(Response.json({ published: false }));
  const publish = await screen.findByRole('button', {
    name: 'Publish Profile',
  });
  expect(screen.getByRole('status')).toHaveTextContent('Profile withdrawn');
  expect(publish).toHaveFocus();
});

it.each([Response.json({}, { status: 503 }), Response.json({})])(
  'does not report withdrawal on unavailable or malformed public readback',
  async unavailable => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ published: true }))
      .mockResolvedValueOnce(ownerResponse(false))
      .mockResolvedValueOnce(unavailable)
      .mockResolvedValueOnce(Response.json({ published: false }));
    vi.stubGlobal('fetch', fetch);
    const user = userEvent.setup();
    renderPanel(true);
    await user.click(
      await screen.findByRole('button', { name: 'Withdraw Profile' })
    );
    const dialog = await screen.findByRole('alertdialog');
    await user.click(
      within(dialog).getByRole('button', { name: 'Withdraw Profile' })
    );

    await user.click(
      await screen.findByRole('button', { name: 'Check Withdrawal' })
    );
    expect(
      await screen.findByRole('button', { name: 'Publish Profile' })
    ).toBeVisible();
    expect(
      fetch.mock.calls.filter(([, init]) => init.method === 'PUT')
    ).toHaveLength(1);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  }
);

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findPageAccountRefusal,
  PAGE_ACCOUNT_HEADER,
  PAGE_ARTIST_HEADER,
} from './page-account-contract';

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => request.headers }));

import { assertPageAccount } from './page-account.server';

const claimed = (id: string) => ({ id, isClaimed: true });
const reserved = (id: string) => ({ id, isClaimed: false });

function sentBy(page: { account?: string; artist?: string; action?: boolean }) {
  request.headers = new Headers();
  if (page.action !== false) request.headers.set('next-action', 'action-id');
  if (page.account) request.headers.set(PAGE_ACCOUNT_HEADER, page.account);
  if (page.artist) request.headers.set(PAGE_ARTIST_HEADER, page.artist);
}

const session = {
  accountId: 'account-a',
  artistId: 'artist-1',
  artists: [claimed('artist-1')],
};

describe('assertPageAccount', () => {
  beforeEach(() => sentBy({}));

  it('accepts the account and artist the page was opened for', async () => {
    sentBy({ account: 'account-a', artist: 'artist-1' });
    await expect(assertPageAccount(session)).resolves.toBeUndefined();
  });

  it('refuses a page opened for another account', async () => {
    sentBy({ account: 'account-b', artist: 'artist-1' });
    await expect(assertPageAccount(session)).rejects.toMatchObject({
      reason: 'account-changed',
    });
  });

  it('refuses a page account when nobody is signed in', async () => {
    sentBy({ account: 'account-a' });
    await expect(
      assertPageAccount({ accountId: null, artistId: null, artists: [] })
    ).rejects.toMatchObject({ reason: 'account-changed' });
  });

  it('refuses a server action that does not say which account it is for', async () => {
    await expect(assertPageAccount(session)).rejects.toMatchObject({
      reason: 'page-account-missing',
    });
  });

  it('leaves page loads, which have no page to compare, unchecked', async () => {
    sentBy({ action: false });
    await expect(assertPageAccount(session)).resolves.toBeUndefined();
  });

  it('refuses another artist on the same account for a different reason', async () => {
    sentBy({ account: 'account-a', artist: 'artist-2' });
    await expect(
      assertPageAccount({
        ...session,
        artists: [claimed('artist-1'), claimed('artist-2')],
      })
    ).rejects.toMatchObject({ reason: 'artist-changed' });
  });

  it('accepts a tab that had no artist after the account gains its first', async () => {
    sentBy({ account: 'account-a' });
    await expect(assertPageAccount(session)).resolves.toBeUndefined();
  });

  it.each([
    ['is still reserved', [claimed('artist-1'), reserved('pending')]],
    ['was released by the approval', [claimed('artist-1')]],
  ])(
    'accepts a tab open during approval when its old artist %s',
    async (_, artists) => {
      sentBy({ account: 'account-a', artist: 'pending' });
      await expect(
        assertPageAccount({ ...session, artists })
      ).resolves.toBeUndefined();
    }
  );

  it('carries a reason the browser can read when the message is hidden', async () => {
    sentBy({ account: 'account-b' });
    const error = await assertPageAccount(session).catch(caught => caught);
    expect(findPageAccountRefusal(`1:E{"digest":"${error.digest}"}`)).toBe(
      'account-changed'
    );
    expect(findPageAccountRefusal('1:E{"digest":"123"}')).toBeNull();
  });
});

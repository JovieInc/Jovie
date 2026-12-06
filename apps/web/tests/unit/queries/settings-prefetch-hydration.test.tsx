import {
  type DehydratedState,
  hydrate,
  QueryClient,
} from '@tanstack/react-query';
import { isValidElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsContactsPage from '@/app/app/(shell)/settings/contacts/page';
import SettingsTouringPage from '@/app/app/(shell)/settings/touring/page';
import { HydrateClient } from '@/lib/queries/HydrateClient';
import { queryKeys } from '@/lib/queries/keys';
import { getQueryClient } from '@/lib/queries/server';

const profileId = 'profile-123';
const touringStatus = { connected: true };
const contacts = [{ id: 'contact-123' }];

vi.mock('@/app/app/(shell)/app-shell-route-context', () => ({
  loadAppShellRouteContext: async () => ({ ok: true, profileId }),
}));
vi.mock('@/app/app/(shell)/dashboard/tour-dates/actions', () => ({
  checkBandsintownConnection: async () => touringStatus,
}));
vi.mock('@/app/app/(shell)/dashboard/contacts/actions', () => ({
  getProfileContactsForOwner: async () => contacts,
}));
vi.mock('@/app/app/(shell)/settings/touring/TouringContent', () => ({
  TouringContent: () => null,
}));
vi.mock('@/app/app/(shell)/settings/contacts/ContactsContent', () => ({
  ContactsContent: () => null,
}));
vi.mock('react', async importOriginal => ({
  ...(await importOriginal<typeof import('react')>()),
  cache: (factory: () => unknown) => {
    const cached = factory();
    return () => cached;
  },
}));

describe('settings query hydration', () => {
  beforeEach(() => getQueryClient().clear());

  it.each([
    [
      SettingsTouringPage,
      queryKeys.tourDates.connection(profileId),
      touringStatus,
    ],
    [SettingsContactsPage, queryKeys.contacts.list(profileId), contacts],
  ] as const)(
    'hands the prefetched data from %s to the browser',
    async (page, key, data) => {
      const element = await page();
      expect(isValidElement(element) && element.type).toBe(HydrateClient);
      if (!isValidElement<{ state: DehydratedState }>(element)) {
        throw new Error('Expected a hydration boundary');
      }
      const browserCache = new QueryClient();
      hydrate(browserCache, element.props.state);
      expect(browserCache.getQueryData(key)).toEqual(data);
    }
  );
});

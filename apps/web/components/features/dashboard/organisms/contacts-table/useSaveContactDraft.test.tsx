import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { queryKeys } from '@/lib/queries';
import type { DashboardContact } from '@/types/contacts';
import { useSaveContactDraft } from './useSaveContactDraft';

const { saveContact, track } = vi.hoisted(() => ({
  saveContact: vi.fn(),
  track: vi.fn(),
}));

vi.mock('@/app/app/(shell)/dashboard/contacts/actions', () => ({
  saveContact,
}));
vi.mock('@/lib/analytics', () => ({ track }));

it('adds an acknowledged draft to the existing profile cache only once', async () => {
  const queryClient = new QueryClient();
  const queryKey = queryKeys.contacts.list('profile-1');
  const existing: DashboardContact = {
    id: 'existing',
    creatorProfileId: 'profile-1',
    personName: 'Manu',
    role: 'bookings',
    territories: [],
    isActive: true,
    sortOrder: 0,
  };
  const saved: DashboardContact = {
    ...existing,
    id: 'saved',
    personName: 'Avery',
    sortOrder: 1,
  };
  const input = {
    profileId: 'profile-1',
    role: saved.role,
    territories: [],
    personName: saved.personName,
  };
  const { result } = renderHook(
    () => useSaveContactDraft('profile-1', 'artist', [existing]),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    }
  );

  saveContact.mockRejectedValueOnce(new Error('offline'));
  await expect(result.current(input, 'draft-key')).rejects.toThrow('offline');
  expect(queryClient.getQueryData(queryKey)).toBeUndefined();
  expect(track).not.toHaveBeenCalled();

  saveContact.mockResolvedValue(saved);
  await expect(result.current(input, 'draft-key')).resolves.toEqual(saved);
  expect(queryClient.getQueryData(queryKey)).toEqual([existing, saved]);
  expect(track).toHaveBeenCalledExactlyOnceWith('contacts_contact_created', {
    handle: 'artist',
    role: 'bookings',
    territory_count: 0,
  });
  await result.current({ ...input, id: saved.id });
  expect(queryClient.getQueryData(queryKey)).toEqual([existing, saved]);
});

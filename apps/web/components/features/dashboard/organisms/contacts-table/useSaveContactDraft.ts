'use client';

import { useQueryClient } from '@tanstack/react-query';
import { saveContact } from '@/app/app/(shell)/dashboard/contacts/actions';
import { track } from '@/lib/analytics';
import { queryKeys } from '@/lib/queries';
import type { DashboardContact, DashboardContactInput } from '@/types/contacts';

export function useSaveContactDraft(
  profileId: string,
  artistHandle: string,
  initialContacts: DashboardContact[]
) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.contacts.list(profileId);

  return async (input: DashboardContactInput, creationId?: string) => {
    const saved = await saveContact(input, creationId);
    queryClient.setQueryData<DashboardContact[]>(
      queryKey,
      (current = initialContacts) =>
        current.some(contact => contact.id === saved.id)
          ? current.map(contact => (contact.id === saved.id ? saved : contact))
          : [...current, saved]
    );

    void queryClient.invalidateQueries({ queryKey });
    track(
      creationId ? 'contacts_contact_created' : 'contacts_contact_updated',
      {
        handle: artistHandle,
        role: saved.role,
        territory_count: saved.territories.length,
      }
    );
    return saved;
  };
}

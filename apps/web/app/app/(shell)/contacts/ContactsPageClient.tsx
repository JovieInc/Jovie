'use client';

import dynamic from 'next/dynamic';
import {
  PAGE_TOOLBAR_META_TEXT_CLASS,
  PageToolbar,
} from '@/components/organisms/table';
import { AudienceWorkspaceSwitch } from '@/features/dashboard/molecules/AudienceWorkspaceSwitch';
import { ContactsTableLoadingShell } from '@/features/dashboard/organisms/contacts-table/ContactsTableLoadingShell';
import { PageErrorState } from '@/features/feedback/PageErrorState';
import { useContactsQuery } from '@/lib/queries';
import { cn } from '@/lib/utils';
import type { DashboardContact } from '@/types/contacts';

const EMPTY_CONTACTS: DashboardContact[] = [];

/**
 * The contacts table in its own chunk and its own hydration pass. Hydrated
 * inline, its first commit (skeleton rows, the measuring ref and layout
 * effects, the right-rail registration) landed in the shell's one blocking
 * hydration task, a 214-220 ms frozen frame on /app/contacts in the
 * production crawl. Behind next/dynamic the server still renders the table,
 * so a cold load shows the same HTML, and the client hydrates it in a later
 * task. The loading shell only shows on a client navigation that beats the
 * chunk, and it paints the table's own loading frame.
 */
const ContactsManager = dynamic(
  () =>
    import('@/features/dashboard/organisms/ContactsManager').then(mod => ({
      default: mod.ContactsManager,
    })),
  { loading: () => <ContactsTableLoadingShell /> }
);

export function ContactsPageClient({
  profileId,
  artistName,
  artistHandle,
}: {
  readonly profileId: string;
  readonly artistName: string;
  readonly artistHandle: string;
}) {
  const { data, isError, isLoading } = useContactsQuery(profileId);

  if (isError && !data) {
    return (
      <div
        className='flex h-full min-h-0 flex-col'
        data-testid='contacts-table'
      >
        <PageToolbar
          start={
            <>
              <AudienceWorkspaceSwitch value='contacts' />
              <span
                className={cn(PAGE_TOOLBAR_META_TEXT_CLASS, 'ml-2 shrink-0')}
                data-testid='contacts-toolbar-count'
              >
                0 contacts
              </span>
            </>
          }
        />
        <div className='flex min-h-0 flex-1 items-center justify-center'>
          <PageErrorState message='Failed to load contacts. Please refresh the page.' />
        </div>
      </div>
    );
  }

  return (
    <ContactsManager
      profileId={profileId}
      artistName={artistName}
      artistHandle={artistHandle}
      initialContacts={data ?? EMPTY_CONTACTS}
      isLoading={isLoading}
    />
  );
}

import type { Metadata } from 'next';
import { AdminPage } from '@/components/features/admin/layout/AdminPage';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';
import { listDrafts } from '@/lib/playlist-drafts/drafts.server';
import { AdminPlaylistsContent } from './AdminPlaylistsContent';
import {
  copyPlaylistDraft,
  createPlaylistDraft,
  switchOffPlaylistDraft,
} from './draft-actions';
import { PlaylistDrafts } from './PlaylistDrafts';
import { approvePlaylist, rejectPlaylist } from './playlist-actions';
import { type AdminPlaylistTab, loadAdminPlaylists } from './playlists-data';

export const metadata: Metadata = { title: 'Playlists — Admin' };
export const runtime = 'nodejs';

const TAB_OPTIONS = [
  { value: 'pending' as const, label: 'Pending' },
  { value: 'drafts' as const, label: 'Private Drafts' },
  { value: 'published' as const, label: 'Published' },
  { value: 'rejected' as const, label: 'Rejected' },
] as const;

export default async function AdminPlaylistsPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ tab?: string }>;
}>) {
  const actorId = await requireCurrentAdminPageAccess();

  const { tab = 'pending' } = await searchParams;
  const currentTab =
    tab === 'drafts'
      ? 'drafts'
      : ((['pending', 'published', 'rejected'].includes(tab)
          ? tab
          : 'pending') as AdminPlaylistTab);

  return (
    <AdminPage
      title='Playlists'
      description={
        currentTab === 'drafts'
          ? 'Create private links for curators.'
          : 'Review and approve pending picks.'
      }
      tabs={{
        param: 'tab',
        value: currentTab,
        options: TAB_OPTIONS,
      }}
      testId='admin-playlists'
    >
      {currentTab === 'drafts' ? (
        <PlaylistDrafts
          initial={await listDrafts(actorId)}
          createAction={createPlaylistDraft}
          copyAction={copyPlaylistDraft}
          disableAction={switchOffPlaylistDraft}
        />
      ) : (
        <AdminPlaylistsContent
          currentTab={currentTab}
          playlists={await loadAdminPlaylists(currentTab)}
          approveAction={approvePlaylist}
          rejectAction={rejectPlaylist}
        />
      )}
    </AdminPage>
  );
}

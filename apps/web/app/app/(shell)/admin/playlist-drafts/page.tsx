import { AdminPage } from '@/components/features/admin/layout/AdminPage';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';
import { listDrafts } from '@/lib/playlist-drafts/drafts.server';
import {
  copyPlaylistDraft,
  createPlaylistDraft,
  switchOffPlaylistDraft,
} from './actions';
import { PlaylistDrafts } from './PlaylistDrafts';

export const metadata = { title: 'Playlist drafts — Admin' };

export default async function PlaylistDraftsPage() {
  const actor = await requireCurrentAdminPageAccess();
  const drafts = await listDrafts(actor);
  return (
    <AdminPage
      title='Playlist drafts'
      description='Create private playlists for curators.'
      testId='admin-playlist-drafts'
    >
      <PlaylistDrafts
        initial={drafts}
        createAction={createPlaylistDraft}
        copyAction={copyPlaylistDraft}
        disableAction={switchOffPlaylistDraft}
      />
    </AdminPage>
  );
}

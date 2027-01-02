import type { DataClass } from '../data-class-types';

export const playlistDraftPreviewsDataClass: DataClass = {
  id: 'playlist-draft-previews',
  title: 'Private playlist draft previews',
  purpose:
    'Staff-minted time-boxed Spotify playlist preview links for curators, ' +
    'including the encrypted share secret and display metadata.',
  owner: 'app/playlists',
  classification: 'compliance',
  tables: ['playlist_drafts'],
  retention:
    '60 days from creation (1440 hours); disabled rows stop serving immediately.',
  deletion: ['expires-at'],
  export: ['none'],
  notes:
    'Table access is revoked from PUBLIC; only the staff app and server ' +
    'routines touch rows. Share addresses are redacted in visit capture.',
};

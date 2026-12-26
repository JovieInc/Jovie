import type { Artist } from '@/types/db';

export const inquiryArtist: Artist = {
  id: 'fixture-inquiry',
  owner_user_id: 'fixture-owner',
  handle: 'ivo',
  name: 'Ivo Lindqvist',
  spotify_id: '',
  published: true,
  is_verified: false,
  is_featured: false,
  marketing_opt_out: false,
  created_at: '2026-01-01T00:00:00Z',
  inquiryRecipients: [
    { category: 'booking', name: 'Elin Strand', territories: [] },
    { category: 'press', name: 'Sola Venn', territories: [] },
  ],
};

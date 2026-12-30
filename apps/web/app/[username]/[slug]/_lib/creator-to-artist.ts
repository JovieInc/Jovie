import type { Artist } from '@/types/db';

interface PublicCreator {
  readonly id: string;
  readonly userId?: string | null;
  readonly username: string;
  readonly usernameNormalized: string | null;
  readonly displayName: string | null;
  readonly avatarUrl: string | null;
}

/** The public creator row in the shape the alerts sign-up takes. */
export function creatorToArtist(creator: PublicCreator): Artist {
  return {
    id: creator.id,
    owner_user_id: creator.userId ?? '',
    handle: creator.usernameNormalized ?? creator.username.toLowerCase(),
    spotify_id: '',
    name: creator.displayName ?? creator.username,
    image_url: creator.avatarUrl ?? undefined,
    published: true,
    is_verified: false,
    is_featured: false,
    marketing_opt_out: false,
    created_at: new Date().toISOString(),
  };
}

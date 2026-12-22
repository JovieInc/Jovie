import { notFound } from 'next/navigation';
import { z } from 'zod';
import { getSessionContext } from '@/lib/auth/session';
import { openKitArtboard } from '@/lib/kits/kit-artboard.server';
import {
  KitLibraryError,
  readKitCollection,
  requireKitAccess,
} from '@/lib/kits/kit-library.server';
import { KitArtboard } from './KitArtboard';

/**
 * Artboard view of one kit's collection in Work (`/app/library?kit=<id>`).
 * Without the KIT_LIBRARY flag the kit reads as absent (404), like any other.
 */
export async function KitArtboardView({ kitId }: { readonly kitId: string }) {
  const id = z.uuid().safeParse(kitId);
  if (!id.success) notFound();
  const { profile, user } = await getSessionContext({ requireProfile: true });
  if (!profile || !user) notFound();
  try {
    await requireKitAccess({ userId: user.id, profileId: profile.id });
    const [board, collection] = await Promise.all([
      openKitArtboard({
        profileId: profile.id,
        actorUserId: user.id,
        kitId: id.data,
      }),
      readKitCollection(profile.id, id.data),
    ]);
    return <KitArtboard initialBoard={board} collection={collection} />;
  } catch (error) {
    if (error instanceof KitLibraryError && error.code === 'kit_not_found')
      notFound();
    throw error;
  }
}

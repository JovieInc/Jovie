'use server';

import { requireAdmin } from '@/lib/admin/middleware';
import { getFreshAuth } from '@/lib/auth/cached';
import {
  createDraft,
  disableDraft,
  draftPath,
} from '@/lib/playlist-drafts/drafts.server';

async function staffId() {
  if (await requireAdmin({ session: 'fresh' }))
    throw new Error('Staff verification required');
  const auth = await getFreshAuth();
  const actor = auth.actorUserId ?? auth.userId;
  if (!actor) throw new Error('Staff verification required');
  return actor;
}

export async function createPlaylistDraft(data: FormData) {
  return createDraft(await staffId(), {
    title: data.get('title'),
    curator: data.get('curator'),
    link: data.get('link'),
  });
}

export async function copyPlaylistDraft(id: string) {
  return draftPath(await staffId(), id);
}

export async function switchOffPlaylistDraft(id: string) {
  await disableDraft(await staffId(), id);
}

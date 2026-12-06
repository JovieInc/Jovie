'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { APP_ROUTES } from '@/constants/routes';
import { getCachedAuth } from '@/lib/auth/cached';
import { activePhotoOwner } from '@/lib/mobile/photos/approved-read';
import { revokeApprovedPhoto } from '@/lib/mobile/photos/store';

export async function revokePhotoApproval(assetId: string) {
  const { userId } = await getCachedAuth();
  const id = z.uuid().safeParse(assetId);
  if (!userId || !id.success) throw new Error('Photo unavailable');
  const owner = await activePhotoOwner(userId);
  if (!owner) throw new Error('Photo unavailable');

  await revokeApprovedPhoto(owner, id.data);
  revalidatePath(APP_ROUTES.LIBRARY);
}

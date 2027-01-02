'use client';

import type { LibraryAssetShareViewModel } from '../asset-share';

export async function requestLibraryAssetShareMutation(
  endpoint: string,
  method: 'POST' | 'PATCH',
  body: Record<string, unknown>
): Promise<LibraryAssetShareViewModel> {
  const response = await fetch(endpoint, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error('Share mutation failed');
  }

  const payload = (await response.json()) as {
    readonly share?: LibraryAssetShareViewModel;
  };

  if (!payload.share) {
    throw new Error('Share mutation missing payload');
  }

  return payload.share;
}

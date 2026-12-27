'use client';

import { upload, uploadPresigned } from '@vercel/blob/client';
import { explainPrivateUploadError } from './private-upload';

// Keep private uploads paired with endpoints that verify the store.
export function uploadPrivateFile(
  pathname: string,
  file: File,
  target: { captureId: string } | { query: URLSearchParams }
) {
  const operation =
    'captureId' in target
      ? uploadPresigned(pathname, file, {
          access: 'private',
          handleUploadUrl: `/api/workflow-captures/${encodeURIComponent(target.captureId)}/upload-token`,
        })
      : upload(pathname, file, {
          access: 'private',
          handleUploadUrl: `/api/inbox/founder-reviews/upload-token?${target.query}`,
        });
  return operation.catch(explainPrivateUploadError);
}

import 'server-only';

import { issueSignedToken } from '@vercel/blob';

export async function issueBlobPutUploadToken(params: {
  readonly pathname: string;
  readonly allowedContentTypes: readonly string[];
  readonly maximumSizeInBytes: number;
  /**
   * Where storage reports a finished upload, so the caller can check the
   * stored object. Signed into the upload URL; the browser cannot change it.
   */
  readonly completion?: {
    readonly callbackUrl: string;
    readonly tokenPayload: string;
  };
}) {
  const allowedContentTypes = [...params.allowedContentTypes];
  const token = await issueSignedToken({
    pathname: params.pathname,
    operations: ['put'],
    allowedContentTypes,
    maximumSizeInBytes: params.maximumSizeInBytes,
  });

  return {
    token,
    urlOptions: {
      allowedContentTypes,
      maximumSizeInBytes: params.maximumSizeInBytes,
      ...params.completion,
    },
  };
}

import 'server-only';

import { type IssueSignedTokenOptions, issueSignedToken } from '@vercel/blob';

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
  /** Names a store other than the shared default one. */
  readonly storage?: Pick<
    IssueSignedTokenOptions,
    'token' | 'oidcToken' | 'storeId'
  >;
}) {
  const allowedContentTypes = [...params.allowedContentTypes];
  const token = await issueSignedToken({
    pathname: params.pathname,
    operations: ['put'],
    allowedContentTypes,
    maximumSizeInBytes: params.maximumSizeInBytes,
    ...params.storage,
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

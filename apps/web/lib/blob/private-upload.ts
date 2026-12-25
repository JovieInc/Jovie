export const PRIVATE_UPLOAD_UNAVAILABLE =
  'Private uploads are unavailable. Please try again later.';

export class PrivateStorageUnavailable extends Error {
  constructor() {
    super(PRIVATE_UPLOAD_UNAVAILABLE);
  }
}

// Both Blob clients discard the error response from the token endpoint.
export function explainPrivateUploadError(error: unknown): never {
  if (
    error instanceof Error &&
    /Failed to\s+retrieve the (client token|presigned URL)/i.test(error.message)
  ) {
    throw new Error(PRIVATE_UPLOAD_UNAVAILABLE, { cause: error });
  }
  throw error;
}

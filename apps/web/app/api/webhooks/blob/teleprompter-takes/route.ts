import {
  type HandleUploadPresignedBody,
  handleUploadPresigned,
} from '@vercel/blob/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute, publicAccess } from '@/lib/api/route-pipeline';
import { env } from '@/lib/env-server';
import { TELEPROMPTER_TAKE_UPLOAD_COMPLETED_PATH } from '@/lib/teleprompter/takes/contract';
import { enforceTeleprompterUploadSizeLimit } from '@/lib/teleprompter/takes/upload-size-limit';

export const runtime = 'nodejs';

const MAX_BODY_BYTES = 32 * 1024;

const envelopeSchema = z.object({
  type: z.literal('blob.upload-completed'),
  payload: z.object({ blob: z.object({ pathname: z.string().min(1) }) }),
});

// The signature covers the body as sent, so validation must not rebuild it.
const bodySchema = z.custom<HandleUploadPresignedBody>(
  value => envelopeSchema.safeParse(value).success
);

/**
 * Vercel Blob calls this when a teleprompter take upload finishes. The caller
 * is authenticated by the provider's Ed25519 signature, checked before any
 * work. A 5xx makes the provider retry.
 */
export const POST = defineRoute(
  {
    route: TELEPROMPTER_TAKE_UPLOAD_COMPLETED_PATH,
    access: publicAccess(),
    body: {
      schema: bodySchema,
      maxBodySize: MAX_BODY_BYTES,
      redactParseErrors: true,
    },
  },
  async ({ request, body }) => {
    const webhookPublicKey = env.BLOB_WEBHOOK_PUBLIC_KEY;
    if (!webhookPublicKey) {
      throw new Error('BLOB_WEBHOOK_PUBLIC_KEY is not configured');
    }
    let verified = false;
    try {
      await handleUploadPresigned({
        body,
        request,
        webhookPublicKey,
        getSignedToken: async () => {
          throw new Error('upload-issuance-not-supported');
        },
        onUploadCompleted: async completed => {
          verified = true;
          await enforceTeleprompterUploadSizeLimit(completed);
        },
      });
    } catch (error) {
      if (verified) throw error;
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
    }
    return NextResponse.json({ received: true });
  }
);

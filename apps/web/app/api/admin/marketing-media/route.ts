import { put } from '@vercel/blob';
import { NextResponse } from 'next/server';
import {
  type OperatorRouteInput,
  operatorAccess,
} from '@/lib/api/route-access';
import { defineRoute } from '@/lib/api/route-pipeline';
import { captureError } from '@/lib/error-tracking';
import {
  lintMarketingAsset,
  MARKETING_ASSET_KINDS,
  type MarketingAssetKind,
} from '@/lib/media/marketing-asset';
import { MARKETING_ASSET_MAX_BYTES } from '@/lib/media/marketing-asset/policy';
import { gatewayVisionJudge } from '@/lib/media/marketing-asset/vision-judge';
import { adminCostRateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

/**
 * Upload marketing art. The taste lint runs first and a failing asset is
 * rejected (422) before anything is written to Blob. A passing upload returns
 * the Blob URL plus the lint receipt; referencing it from the live site is a
 * separate publish of the `marketing-media` content record.
 */
async function postHandler({ request }: OperatorRouteInput) {
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  const kind = String(form?.get('kind') ?? '');
  const title = form?.get('title');
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json(
      { error: 'Attach an image as "file"' },
      { status: 400, headers: NO_STORE }
    );
  }
  if (!(MARKETING_ASSET_KINDS as readonly string[]).includes(kind)) {
    return NextResponse.json(
      { error: `kind must be one of ${MARKETING_ASSET_KINDS.join(', ')}` },
      { status: 400, headers: NO_STORE }
    );
  }
  if (file.size > MARKETING_ASSET_MAX_BYTES) {
    return NextResponse.json(
      { error: 'File is too large' },
      { status: 413, headers: NO_STORE }
    );
  }

  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const result = await lintMarketingAsset({
      bytes,
      fileName: file.name,
      mimeType: file.type,
      kind: kind as MarketingAssetKind,
      title: typeof title === 'string' ? title : null,
      judge: gatewayVisionJudge,
    });
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, violations: result.violations },
        { status: 422, headers: NO_STORE }
      );
    }
    const extension = file.name.split('.').pop()?.toLowerCase() ?? 'img';
    const blob = await put(
      `marketing/${kind}/${result.sha256.slice(0, 16)}.${extension}`,
      bytes,
      { access: 'public', contentType: file.type, addRandomSuffix: false }
    );
    return NextResponse.json(
      {
        ok: true,
        url: blob.url,
        sha256: result.sha256,
        width: result.width,
        height: result.height,
        lintedAt: new Date().toISOString(),
        vision: result.vision,
      },
      { headers: NO_STORE }
    );
  } catch (error) {
    captureError('Marketing media upload failed', error);
    return NextResponse.json(
      { error: 'Upload failed' },
      { status: 500, headers: NO_STORE }
    );
  }
}

export const POST = defineRoute(
  {
    route: '/api/admin/marketing-media',
    access: operatorAccess({ session: 'fresh' }),
    rateLimit: adminCostRateLimit,
  },
  postHandler
);

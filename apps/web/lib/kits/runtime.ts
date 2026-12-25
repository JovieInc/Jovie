import 'server-only';
import { put } from '@vercel/blob';
import { generateImage } from 'ai';
import { gateway } from '@/lib/ai/sdk';
import {
  getBlobCommandOptions,
  isBlobStorageConfigured,
} from '@/lib/blob-config';
import { assertGatewayImageModelAllowed } from '@/lib/constants/ai-models';
import { captureError } from '@/lib/error-tracking';
import { RATE_LIMITERS } from '@/lib/rate-limit/config';
import { createRateLimiter } from '@/lib/rate-limit/rate-limiter';
import { logger } from '@/lib/utils/logger';
import type {
  KitImageGenerator,
  KitShotBudget,
  KitShotDeps,
  KitShotFailureRecord,
  KitShotStore,
} from './generate';
import { gatewayKitJudge } from './kit-check';

/** Global limiter key: one shared daily budget across all creators. */
export const KIT_SHOT_GLOBAL_BUDGET_KEY = 'all';

const ownerLimiter = createRateLimiter(RATE_LIMITERS.kitShotAttempts, {
  requireRedis: true,
});
const globalLimiter = createRateLimiter(RATE_LIMITERS.kitShotAttemptsGlobal, {
  requireRedis: true,
});

function bufferFromImage(image: unknown): Buffer {
  const candidate = image as {
    readonly uint8Array?: Uint8Array;
    readonly base64?: string;
  };
  if (candidate.uint8Array) return Buffer.from(candidate.uint8Array);
  if (candidate.base64) return Buffer.from(candidate.base64, 'base64');
  throw new TypeError('Gateway image result did not include image bytes');
}

/** Pinned model through the Gateway, with the kit refs as reference images. */
export const gatewayKitImageGenerator: KitImageGenerator = async input => {
  assertGatewayImageModelAllowed(input.pin.imageModelId);
  const result = await generateImage({
    model: gateway.image(input.pin.imageModelId),
    prompt: { text: input.prompt, images: input.refs.map(ref => ref.url) },
    size: input.pin.size,
    n: 1,
    maxRetries: 0,
  });
  const first = result.images[0];
  if (!first) throw new TypeError('Gateway returned no image');
  return bufferFromImage(first);
};

/** Global cap first, then the creator's own daily cap. */
export const limiterKitShotBudget: KitShotBudget = {
  async reserveAttempt(ownerId) {
    for (const [limiter, key, label] of [
      [globalLimiter, KIT_SHOT_GLOBAL_BUDGET_KEY, 'global'],
      [ownerLimiter, ownerId, 'creator'],
    ] as const) {
      const result = await limiter.limit(key);
      if (!result.success) {
        return {
          ok: false,
          reason: result.reason ?? `${label} daily kit shot cap reached`,
        };
      }
    }
    return { ok: true };
  },
};

function shotPath(ownerId: string, kitId: string, jobId: string): string {
  return `kits/${ownerId}/${kitId}/shots/${jobId}`;
}

async function putJson(path: string, value: unknown): Promise<string> {
  const blob = await put(path, JSON.stringify(value, null, 2), {
    access: 'public',
    ...getBlobCommandOptions(),
    contentType: 'application/json',
    cacheControlMaxAge: 60,
    addRandomSuffix: false,
    allowOverwrite: true,
  });
  return blob.url;
}

/**
 * Passing images land on Vercel Blob with their provenance beside them.
 * Failures write a record only; a failed image is never stored or shown.
 */
export const blobKitShotStore: KitShotStore = {
  async savePassing({ ownerId, image, provenance }) {
    if (!isBlobStorageConfigured()) {
      throw new TypeError('Blob storage not configured');
    }
    const base = shotPath(ownerId, provenance.plan.kit.kitId, provenance.jobId);
    const blob = await put(`${base}/image.png`, image, {
      access: 'public',
      ...getBlobCommandOptions(),
      contentType: 'image/png',
      cacheControlMaxAge: 60 * 60 * 24 * 365,
      addRandomSuffix: false,
    });
    await putJson(`${base}/provenance.json`, { ...provenance, url: blob.url });
    return { url: blob.url };
  },
  async recordFailure(record) {
    logger.warn('[kits] kit shot failed', {
      jobId: record.jobId,
      kitId: record.kitId,
      reason: record.reason,
      attempts: record.attempts.length,
    });
    if (!isBlobStorageConfigured()) return;
    await putJson(
      `${shotPath(record.ownerId, record.kitId, record.jobId)}/failure.json`,
      record
    );
  },
};

export async function alertKitShotFailure(
  record: KitShotFailureRecord
): Promise<void> {
  await captureError(
    'Kit shot failed without output',
    new Error(`kit shot ${record.jobId}: ${record.reason}`),
    {
      route: 'workflow:kit-shot',
      jobId: record.jobId,
      kitId: record.kitId,
      reason: record.reason,
      detail: record.detail,
      estimatedUsd: record.estimatedUsd,
    },
    record.reason === 'budget-exhausted' ? 'warning' : 'error'
  );
}

export function defaultKitShotDeps(): KitShotDeps {
  return {
    generateImage: gatewayKitImageGenerator,
    judge: gatewayKitJudge,
    budget: limiterKitShotBudget,
    store: blobKitShotStore,
    alert: alertKitShotFailure,
  };
}

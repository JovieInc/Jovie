import type { NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyCronRequest } from '@/lib/cron/auth';
import {
  handleCronEvidencePost,
  jsonResponse,
} from '@/lib/cron/evidence-route';
import {
  goldenPathQualification,
  stagingWalkSchema,
} from '@/lib/ovie/certifications/golden-path-streak';
import {
  goldenPathCertificate,
  surfaceCertifications,
} from '@/lib/ovie/certifications/prod-golden-path-carry';
import {
  certifiedProdGoldenPathSurfaces,
  PROD_GOLDEN_PATH_RECEIPT_SCHEMA,
  PROD_GOLDEN_PATH_STATUSES,
  PROD_GOLDEN_PATH_SURFACE_IDS,
  ProdGoldenPathPersistenceError,
  type ProdGoldenPathReceipt,
  readProdGoldenPathLedger,
  recordProdGoldenPathRun,
  recordQualityContractObservations,
} from '@/lib/ovie/certifications/prod-golden-path-ledger';
import { recordGoldenPathQualityExposureIfCertified } from '@/lib/ovie/certifications/quality-scoreboard-producer';
import { postgresRecordBackend } from '@/lib/ovie/mcp/postgres-backend';
import { logger } from '@/lib/utils/logger';
import { isCertEvidence } from '../../../../../../../scripts/lib/prod-cert-evidence.mjs';

/**
 * Machine write-back for the production golden-path certification run
 * (JOV-9625): .github/workflows/postdeploy-probes.yml -> scripts/prod-cert.mjs.
 * One receipt per surface, bound to the deployed SHA. Evidence only; founder
 * decisions never enter through this route.
 */

export const runtime = 'nodejs';

const ROUTE = '/api/internal/ovie/golden-path-evidence';
// Eight per-surface receipts, each possibly carrying a JPEG evidence frame
// (JOV-9625): 8 × ~250KB data-URL ceiling leaves headroom under ~4MB.
const MAX_BODY_BYTES = 4 * 1024 * 1024;

const text = z.string().min(1).max(2_000);
const iso = z.string().datetime({ offset: true });
const status = z.enum(PROD_GOLDEN_PATH_STATUSES);
const sha = z.string().regex(/^[0-9a-f]{40}$/u);
const evidenceSchema = z
  .object({
    environment: z.enum(['production', 'preview', 'local']),
    appSha: sha,
    harnessSha: sha,
    deploymentId: z.string().min(1).max(200).nullable(),
    origin: z.string().url().max(500),
  })
  .strict()
  .refine(isCertEvidence, 'invalid evidence identity');

const checkSchema = z
  .object({
    id: text,
    status: z.enum([...PROD_GOLDEN_PATH_STATUSES, 'skipped']),
    startedAt: iso,
    endedAt: iso,
    summary: z.string().max(2_000),
    evidence: evidenceSchema.nullish(),
    failureClass: z
      .enum([
        'product',
        'environment',
        'provider',
        'harness',
        'evidence',
        'unknown',
      ])
      .optional(),
  })
  .strict();

const receiptSchema = z
  .object({
    schema: z.literal(PROD_GOLDEN_PATH_RECEIPT_SCHEMA),
    surface: z.enum(PROD_GOLDEN_PATH_SURFACE_IDS as [string, ...string[]]),
    status,
    sha,
    deploymentId: z.string().max(200).nullable(),
    startedAt: iso,
    endedAt: iso,
    runUrl: z.string().url().max(500).nullable(),
    screenIds: z.array(text).max(40),
    identity: z.enum(['anonymous', 'creator-ready', 'new-user']),
    checks: z.array(checkSchema).max(40),
    // The "looks good" lens (Pen checks): evidence only, never the verdict.
    looks: z
      .object({ status, checks: z.array(checkSchema).max(10) })
      .strict()
      .nullish(),
    blocker: z.string().max(2_000).nullable(),
    issueUrl: z.string().url().max(500).nullable(),
    observations: z
      .array(
        z
          .object({
            contractId: text,
            dimension: text,
            value: z.number().finite(),
            unit: text,
            sampleSize: z.number().int().nonnegative(),
            evidence: evidenceSchema.nullish(),
          })
          .strict()
      )
      .max(40),
    // Per-surface browser evidence (JOV-9625). Null/absent means the surface
    // was not browser-exercised — recorded as absent, never as a clean zero.
    consoleErrorCount: z.number().int().nonnegative().nullish(),
    networkErrorCount: z.number().int().nonnegative().nullish(),
    screenshot: z
      .object({
        format: z.literal('jpeg'),
        dataUrl: z.string().startsWith('data:image/jpeg;base64,').max(400_000),
      })
      .strict()
      .nullish(),
    // One admin certifications-inventory readback per run, carried on the
    // landing receipt. Evidence only: a not-viable admin fixture records
    // 'blocked' with the exact reason and never turns a surface red.
    adminInventoryReadback: z
      .object({
        status: z.enum(['passed', 'blocked', 'failed']),
        detail: z.string().max(2_000),
      })
      .strict()
      .nullish(),
    // JOV-14402: a carried receipt names the run that exercised the step;
    // the ledger checks it is a pass for another SHA.
    carriedFrom: z
      .object({
        sha,
        endedAt: iso,
        runUrl: z.string().url().max(500).nullable(),
      })
      .strict()
      .nullish(),
  })
  .strict();

const bodySchema = z.union([
  z.object({ receipts: z.array(receiptSchema).min(1).max(20) }).strict(),
  z.object({ stagingWalk: stagingWalkSchema }).strict(),
]);

export async function POST(request: Request): Promise<NextResponse> {
  return handleCronEvidencePost(request, {
    route: ROUTE,
    maxBytes: MAX_BODY_BYTES,
    schema: bodySchema,
    invalidLabel: 'invalid_receipts',
    handle: async data => {
      try {
        const backend = postgresRecordBackend();
        if ('stagingWalk' in data) {
          await recordProdGoldenPathRun({
            backend,
            receipts: [],
            stagingWalk: data.stagingWalk,
          });
          return jsonResponse({ ok: true }, 200);
        }
        const recordedAt = new Date().toISOString();
        const result = await recordProdGoldenPathRun({
          backend,
          receipts: data.receipts as unknown as ProdGoldenPathReceipt[],
        });
        // JOV-9625 outcome rework: fold the run's quality-contract
        // observations into the observations ledger so the six contracts'
        // observed values are populated from evidence.
        await recordQualityContractObservations({
          backend,
          receipts: data.receipts as unknown as ProdGoldenPathReceipt[],
        });
        const ledger = await readProdGoldenPathLedger(backend);
        const qualityScoreboard =
          await recordGoldenPathQualityExposureIfCertified({
            backend,
            ledger,
            recordedAt,
          });
        return jsonResponse({ ok: true, ...result, qualityScoreboard }, 200);
      } catch (error) {
        if (error instanceof ProdGoldenPathPersistenceError) {
          return jsonResponse(
            { error: 'rejected', message: error.message },
            422
          );
        }
        logger.error('[golden-path-evidence] ingest failed', {
          error: error instanceof Error ? error.message : String(error),
        });
        return jsonResponse({ error: 'ingest_failed' }, 503);
      }
    },
  });
}

export const PROD_GOLDEN_PATH_CERTIFIED_SCHEMA =
  'jovie.prod-golden-path-certified/v1' as const;

/**
 * Which golden-path surfaces hold a production certification for the release
 * the ledger speaks for (servedSha: its newest receipt's SHA). Read by the
 * production alias perf gate (production-release.yml) so it blocks only on
 * certified pages, and by the post-deploy carry decision
 * (scripts/golden-path-cert-reuse.mjs) per surface. JOV-14402: no time
 * window. Cron-secret authenticated, like the write path.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const authError = verifyCronRequest(request, { route: ROUTE });
  if (authError) return authError;
  try {
    const ledger = await readProdGoldenPathLedger(postgresRecordBackend());
    return jsonResponse(
      {
        schema: PROD_GOLDEN_PATH_CERTIFIED_SCHEMA,
        ledger: ledger ? 'present' : 'missing',
        certifiedSurfaces: certifiedProdGoldenPathSurfaces(ledger),
        qualification: goldenPathQualification(ledger?.streaks),
        certificate: goldenPathCertificate(ledger),
        ...surfaceCertifications(ledger, PROD_GOLDEN_PATH_SURFACE_IDS),
        generatedAt: new Date().toISOString(),
      },
      200
    );
  } catch (error) {
    logger.error('[golden-path-evidence] certified read failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return jsonResponse({ error: 'read_failed' }, 503);
  }
}

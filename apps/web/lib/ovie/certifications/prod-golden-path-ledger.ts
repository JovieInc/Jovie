import { createHash } from 'node:crypto';
import type {
  CertificationEvidenceReceipt,
  CertificationReviewPacket,
} from '@/lib/agent-os/certification';
import { JOVIE_CERTIFICATION_CONTRACT } from '@/lib/agent-os/certification';
import {
  CERTIFICATION_PERSISTENCE_TTL_SECONDS,
  type CertificationRecordBackend,
  mutateCertificationRecord,
} from '@/lib/agent-os/certification-cas';
import {
  type CertificationRatchetedBars,
  certificationSpecForSurface,
  effectiveBars,
  evaluateCertification,
  isCertificationRatchetedBars,
  ratchetCertificationBars,
} from '@/lib/certification/spec';
import {
  type CertEvidence,
  isCertEvidence,
  surfaceEvidenceProblem,
} from '../../../../../scripts/lib/prod-cert-evidence.mjs';
import type { CertificationPacketFile } from './packet-files.server';
import {
  isFutureDated,
  isProdGoldenPathLastPassed,
  isProdGoldenPathPassRef,
  isSurfaceCertifiedOn,
  ledgerServedSha,
  nextLastPassed,
  type ProdGoldenPathLastPassed,
  type ProdGoldenPathPassRef,
} from './prod-golden-path-carry';
import { runtimeState, summarize } from './prod-golden-path-projection';
import {
  isProdGoldenPathCheckWindows,
  nextCheckWindows,
  type ProdGoldenPathCheckWindows,
  surfaceCheckWindows,
} from './prod-golden-path-window';
import type { OvieCertificationDomainId } from './types';

export type { ProdGoldenPathRuntimeState } from './prod-golden-path-projection';

/**
 * Production golden-path certification ledger (JOV-9625): stores the latest
 * SHA-bound post-deploy receipt per surface and projects runtime_dogfood
 * packets into `/api/ovie/certifications`. A missing ledger is never a zero.
 */

export const PROD_GOLDEN_PATH_RECEIPT_SCHEMA =
  'jovie.prod-golden-path-receipt/v1' as const;
export const PROD_GOLDEN_PATH_LEDGER_CONTRACT =
  'jovie.prod-golden-path-ledger/v1' as const;
export const PROD_GOLDEN_PATH_LEDGER_KEY =
  'jovie:certification:v1:prod-golden-path' as const;
const SCHEMA_VERSION = 1 as const;
const HISTORY_LIMIT = 20;

/** Launch order. Each surface maps to the inventory domain that shows it. */
export const PROD_GOLDEN_PATH_SURFACES = {
  landing: { title: 'Landing', domain: 'flows' },
  'signup-signin': { title: 'Signup and sign-in', domain: 'flows' },
  claim: { title: 'Claim a handle', domain: 'flows' },
  onboarding: { title: 'Onboarding to first value', domain: 'flows' },
  chat: { title: 'In-app chat first reply', domain: 'flows' },
  'public-profile': { title: 'Public profile', domain: 'public_profiles' },
  smartlink: { title: 'Release smartlinks', domain: 'smart_links' },
  checkout: { title: 'Checkout entry', domain: 'flows' },
} as const satisfies Record<
  string,
  { title: string; domain: OvieCertificationDomainId }
>;

export type ProdGoldenPathSurfaceId = keyof typeof PROD_GOLDEN_PATH_SURFACES;
export const PROD_GOLDEN_PATH_SURFACE_IDS = Object.keys(
  PROD_GOLDEN_PATH_SURFACES
) as ProdGoldenPathSurfaceId[];

export const PROD_GOLDEN_PATH_STATUSES = [
  'passed',
  'failed',
  'blocked',
] as const;
export type ProdGoldenPathStatus = (typeof PROD_GOLDEN_PATH_STATUSES)[number];

export interface ProdGoldenPathCheck {
  readonly id: string;
  readonly status: ProdGoldenPathStatus | 'skipped';
  readonly startedAt: string;
  readonly endedAt: string;
  readonly summary: string;
  readonly evidence?: CertEvidence | null;
  readonly failureClass?:
    | 'product'
    | 'environment'
    | 'provider'
    | 'harness'
    | 'evidence'
    | 'unknown';
}

export interface ProdGoldenPathObservation {
  readonly contractId: string;
  readonly dimension: string;
  readonly value: number;
  readonly unit: string;
  readonly sampleSize: number;
  readonly evidence?: CertEvidence | null;
}

/**
 * Per-surface browser evidence folded into the receipt (JOV-9625 outcome
 * rework). Optional so receipts recorded before the fields existed keep
 * parsing; null means the surface was not browser-exercised, never a zero.
 */
export interface ProdGoldenPathScreenshot {
  readonly format: 'jpeg';
  readonly dataUrl: string;
}

/**
 * One admin certifications-inventory readback attempt per run (JOV-9625
 * outcome rework): the readback signs in as the documented CI admin fixture
 * and reads `GET /api/ovie/certifications`. Evidence only — it never turns
 * a surface red; a not-viable fixture records 'blocked' with the exact
 * reason.
 */
export interface ProdGoldenPathAdminReadback {
  readonly status: 'passed' | 'blocked' | 'failed';
  readonly detail: string;
}

export interface ProdGoldenPathReceipt {
  readonly schema: typeof PROD_GOLDEN_PATH_RECEIPT_SCHEMA;
  readonly surface: ProdGoldenPathSurfaceId;
  readonly status: ProdGoldenPathStatus;
  /** Exact deployed commit, from /api/health/build-info. */
  readonly sha: string;
  readonly deploymentId: string | null;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly runUrl: string | null;
  readonly screenIds: readonly string[];
  readonly identity: 'anonymous' | 'creator-ready' | 'new-user';
  readonly checks: readonly ProdGoldenPathCheck[];
  /** Advisory visual review, separate from functional certification. */
  readonly looks?: {
    readonly status: ProdGoldenPathStatus;
    readonly checks: readonly ProdGoldenPathCheck[];
  } | null;
  /** Why the surface could not be exercised. Required when blocked. */
  readonly blocker: string | null;
  readonly issueUrl: string | null;
  readonly observations: readonly ProdGoldenPathObservation[];
  readonly consoleErrorCount?: number | null;
  readonly networkErrorCount?: number | null;
  readonly screenshot?: ProdGoldenPathScreenshot | null;
  readonly adminInventoryReadback?: ProdGoldenPathAdminReadback | null;
  /** JOV-14402: a carried pass names the run that exercised the step. */
  readonly carriedFrom?: ProdGoldenPathPassRef | null;
}

export interface ProdGoldenPathSurfaceRecord {
  readonly latest: ProdGoldenPathReceipt;
  readonly lastPassedSha: string | null;
  /** JOV-14402; absent on records written before it (prod-golden-path-carry). */
  readonly lastPassed?: ProdGoldenPathLastPassed | null;
  readonly history: readonly {
    readonly sha: string;
    readonly status: ProdGoldenPathStatus;
    readonly endedAt: string;
  }[];
  /** JOV-17789 per-check rolling window; absent on older records. */
  readonly checkWindows?: ProdGoldenPathCheckWindows | null;
  /** JOV-17789 bars this door earned by certifying; they only tighten. */
  readonly certifiedBars?: CertificationRatchetedBars | null;
}

export interface ProdGoldenPathLedger {
  readonly schemaVersion: typeof SCHEMA_VERSION;
  readonly contract: typeof PROD_GOLDEN_PATH_LEDGER_CONTRACT;
  readonly surfaces: Readonly<Record<string, ProdGoldenPathSurfaceRecord>>;
  readonly updatedAt: string;
}

export class ProdGoldenPathPersistenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProdGoldenPathPersistenceError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIso(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

const SHA_RE = /^[0-9a-f]{40}$/u;

function isCheck(value: unknown): value is ProdGoldenPathCheck {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    (value.status === 'skipped' ||
      (PROD_GOLDEN_PATH_STATUSES as readonly unknown[]).includes(
        value.status
      )) &&
    isIso(value.startedAt) &&
    isIso(value.endedAt) &&
    typeof value.summary === 'string' &&
    (value.evidence == null || isCertEvidence(value.evidence))
  );
}

export function isProdGoldenPathReceipt(
  value: unknown
): value is ProdGoldenPathReceipt {
  if (!isRecord(value)) return false;
  if (value.schema !== PROD_GOLDEN_PATH_RECEIPT_SCHEMA) return false;
  if (
    typeof value.surface !== 'string' ||
    !(value.surface in PROD_GOLDEN_PATH_SURFACES)
  ) {
    return false;
  }
  if (
    !(PROD_GOLDEN_PATH_STATUSES as readonly unknown[]).includes(value.status)
  ) {
    return false;
  }
  if (typeof value.sha !== 'string' || !SHA_RE.test(value.sha)) return false;
  if (!isIso(value.startedAt) || !isIso(value.endedAt)) return false;
  if (Date.parse(value.endedAt) < Date.parse(value.startedAt)) return false;
  if (!Array.isArray(value.checks) || !value.checks.every(isCheck)) {
    return false;
  }
  if (!Array.isArray(value.screenIds)) return false;
  // A passed surface cannot hide a failed or blocked check.
  if (
    value.status === 'passed' &&
    value.checks.some(c => c.status !== 'passed')
  ) {
    return false;
  }
  if (value.status === 'passed' && value.checks.length === 0) return false;
  if (
    value.status === 'blocked' &&
    (typeof value.blocker !== 'string' || value.blocker.length === 0)
  ) {
    return false;
  }
  // A carried receipt is a pass for this SHA that names an earlier one.
  const from = value.carriedFrom;
  return (
    from === undefined ||
    from === null ||
    (value.status === 'passed' &&
      isProdGoldenPathPassRef(from) &&
      from.sha !== value.sha)
  );
}

function emptyLedger(updatedAt: string): ProdGoldenPathLedger {
  return {
    schemaVersion: SCHEMA_VERSION,
    contract: PROD_GOLDEN_PATH_LEDGER_CONTRACT,
    surfaces: {},
    updatedAt,
  };
}

export function parseProdGoldenPathLedger(raw: unknown): ProdGoldenPathLedger {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      throw new ProdGoldenPathPersistenceError(
        'Production golden-path ledger is not valid JSON.'
      );
    }
  }
  if (
    !isRecord(value) ||
    value.schemaVersion !== SCHEMA_VERSION ||
    value.contract !== PROD_GOLDEN_PATH_LEDGER_CONTRACT ||
    !isRecord(value.surfaces) ||
    !isIso(value.updatedAt)
  ) {
    throw new ProdGoldenPathPersistenceError(
      'Production golden-path ledger has an unexpected shape.'
    );
  }
  for (const [id, record] of Object.entries(value.surfaces)) {
    if (
      !isRecord(record) ||
      !isProdGoldenPathReceipt(record.latest) ||
      record.latest.surface !== id ||
      !(
        record.lastPassed === undefined ||
        record.lastPassed === null ||
        isProdGoldenPathLastPassed(record.lastPassed)
      ) ||
      !(
        record.checkWindows == null ||
        isProdGoldenPathCheckWindows(record.checkWindows)
      ) ||
      !(
        record.certifiedBars == null ||
        isCertificationRatchetedBars(record.certifiedBars)
      )
    ) {
      throw new ProdGoldenPathPersistenceError(
        `Production golden-path record ${id} is invalid.`
      );
    }
  }
  return value as unknown as ProdGoldenPathLedger;
}

/** A missing ledger is disconnected evidence, never a measured zero. */
export async function readProdGoldenPathLedger(
  backend: CertificationRecordBackend
): Promise<ProdGoldenPathLedger | null> {
  const raw = await backend.get(PROD_GOLDEN_PATH_LEDGER_KEY);
  return raw === null || raw === undefined
    ? null
    : parseProdGoldenPathLedger(raw);
}

/**
 * Surfaces certified on the release the ledger speaks for, in launch order
 * (JOV-14402: a certification belongs to its release and never ages out).
 * The production alias perf gate blocks only on these (Tim 2026-10-31); a
 * missing ledger certifies nothing, so it can never block.
 */
export function certifiedProdGoldenPathSurfaces(
  ledger: ProdGoldenPathLedger | null
): ProdGoldenPathSurfaceId[] {
  const servedSha = ledgerServedSha(ledger);
  return PROD_GOLDEN_PATH_SURFACE_IDS.filter(id =>
    isSurfaceCertifiedOn(ledger?.surfaces[id], servedSha)
  );
}

export type ProdGoldenPathRecordResult = {
  readonly recorded: readonly ProdGoldenPathSurfaceId[];
  /** Receipts not newer than the stored latest for their surface. */
  readonly stale: readonly ProdGoldenPathSurfaceId[];
};

/**
 * One run posts one receipt per surface. A receipt older than the stored
 * latest for its surface is ignored so a slow older run can never overwrite a
 * newer verdict.
 */
export async function recordProdGoldenPathRun(input: {
  readonly backend: CertificationRecordBackend;
  readonly receipts: readonly ProdGoldenPathReceipt[];
  readonly recordedAt?: string;
}): Promise<ProdGoldenPathRecordResult> {
  const recordedAt = input.recordedAt ?? new Date().toISOString();
  for (const receipt of input.receipts) {
    if (
      !isProdGoldenPathReceipt(receipt) ||
      isFutureDated(receipt.endedAt, recordedAt) ||
      (receipt.status === 'passed' &&
        surfaceEvidenceProblem(receipt.checks, receipt.surface, {
          appSha: receipt.sha,
          deploymentId: receipt.deploymentId,
          carriedFrom: receipt.carriedFrom?.sha,
        }))
    ) {
      throw new ProdGoldenPathPersistenceError(
        `Golden-path receipt for ${String((receipt as { surface?: unknown })?.surface)} is invalid.`
      );
    }
  }
  return mutateCertificationRecord<
    ProdGoldenPathLedger,
    ProdGoldenPathRecordResult
  >({
    backend: input.backend,
    key: PROD_GOLDEN_PATH_LEDGER_KEY,
    initialize: () =>
      input.backend.setIfAbsent(
        PROD_GOLDEN_PATH_LEDGER_KEY,
        JSON.stringify(emptyLedger(recordedAt)),
        CERTIFICATION_PERSISTENCE_TTL_SECONDS
      ),
    parse: parseProdGoldenPathLedger,
    validate: parseProdGoldenPathLedger,
    error: message => new ProdGoldenPathPersistenceError(message),
    update: ledger => {
      const surfaces: Record<string, ProdGoldenPathSurfaceRecord> = {
        ...ledger.surfaces,
      };
      const recorded: ProdGoldenPathSurfaceId[] = [];
      const stale: ProdGoldenPathSurfaceId[] = [];
      for (const receipt of input.receipts) {
        const existing = surfaces[receipt.surface];
        const checkWindows = nextCheckWindows(
          existing ? surfaceCheckWindows(existing) : undefined,
          receipt
        );
        if (
          existing &&
          Date.parse(receipt.endedAt) <= Date.parse(existing.latest.endedAt)
        ) {
          // An older receipt (a parallel walk) still counts as a run.
          surfaces[receipt.surface] = withCertifiedBars({
            ...existing,
            checkWindows,
          });
          stale.push(receipt.surface);
          continue;
        }
        surfaces[receipt.surface] = withCertifiedBars({
          checkWindows,
          certifiedBars: existing?.certifiedBars ?? null,
          latest: receipt,
          lastPassedSha:
            receipt.status === 'passed'
              ? receipt.sha
              : (existing?.lastPassedSha ?? null),
          lastPassed: nextLastPassed(existing, receipt),
          history: [
            ...(existing?.history ?? []),
            {
              sha: receipt.sha,
              status: receipt.status,
              endedAt: receipt.endedAt,
            },
          ].slice(-HISTORY_LIMIT),
        });
        recorded.push(receipt.surface);
      }
      if (recorded.length === 0 && stale.length === 0) {
        return { ledger, result: { recorded, stale } };
      }
      return {
        ledger: { ...ledger, surfaces, updatedAt: recordedAt },
        result: { recorded, stale },
      };
    },
  });
}

/** Ratchet a door's bars when the updated record certifies (JOV-17789). */
function withCertifiedBars(
  record: ProdGoldenPathSurfaceRecord
): ProdGoldenPathSurfaceRecord {
  const spec = certificationSpecForSurface(record.latest.surface);
  if (!spec) return record;
  const verdict = evaluateCertification(spec, record);
  if (!verdict.certified) return record;
  return {
    ...record,
    certifiedBars: ratchetCertificationBars(
      effectiveBars(spec.bars, record.certifiedBars),
      verdict
    ),
  };
}

const EVIDENCE_STATUS = {
  passed: 'passed',
  failed: 'failed',
  blocked: 'blocked',
} as const satisfies Record<
  ProdGoldenPathStatus,
  'passed' | 'failed' | 'blocked'
>;

/**
 * Project each surface into Ovie inventory `runtime_dogfood` packets bound to
 * the deployed SHA (`certified` / `expired` / `missing` + browser telemetry).
 */
export function prodGoldenPathPacketFiles(
  ledger: ProdGoldenPathLedger,
  options: { readonly nowMs?: number } = {}
): CertificationPacketFile[] {
  const nowMs = options.nowMs ?? Date.now();
  const servedSha = ledgerServedSha(ledger);
  const files: CertificationPacketFile[] = [];
  for (const id of PROD_GOLDEN_PATH_SURFACE_IDS) {
    const record = ledger.surfaces[id];
    const receipt = record?.latest;
    const state = runtimeState(record, servedSha);
    const meta = PROD_GOLDEN_PATH_SURFACES[id];
    const summary = summarize(receipt, state, servedSha);
    const visualProof: CertificationEvidenceReceipt[] = [];
    if (receipt?.screenshot) {
      visualProof.push({
        id: `prod-golden-path-screenshot:${id}`,
        tier: 'runtime_dogfood',
        status: 'passed',
        sourceSha: receipt.sha,
        ref: receipt.screenshot.dataUrl,
        digest: createHash('sha256')
          .update(receipt.screenshot.dataUrl)
          .digest('hex'),
        summary: `JPEG evidence frame for ${id} on ${receipt.sha.slice(0, 8)}`,
      });
    }
    const packet: CertificationReviewPacket = {
      contract: JOVIE_CERTIFICATION_CONTRACT,
      subject: {
        id: `golden-path:${id}`,
        kind: 'production-surface',
        title: `${meta.title} (production)`,
      },
      source: receipt
        ? {
            repository: 'JovieInc/Jovie',
            ref: 'production',
            sha: receipt.sha,
            paths: [...receipt.screenIds],
            digest: null,
          }
        : null,
      canonicalReferences: [],
      invariantEvaluation: [],
      testsCoverage: [],
      visualProof,
      requiredVariants: [],
      itemMedia: [],
      operational: {
        runtimeDogfood: [
          receipt
            ? {
                id: `prod-golden-path:${id}:${receipt.sha.slice(0, 8)}`,
                tier: 'runtime_dogfood',
                // A pass for an older release is pending recertification,
                // not a pass for the served one.
                status:
                  state === 'expired' || state === 'unverified'
                    ? 'pending'
                    : EVIDENCE_STATUS[receipt.status],
                sourceSha: receipt.sha,
                ref: receipt.runUrl ?? 'prod-golden-path',
                digest: null,
                summary,
              }
            : {
                id: `prod-golden-path:${id}:missing`,
                tier: 'runtime_dogfood',
                status: 'missing',
                sourceSha: null,
                ref: 'prod-golden-path',
                digest: null,
                summary,
              },
        ],
      },
    };
    files.push({
      domain: meta.domain,
      surface: meta.title,
      owner: null,
      packetUpdatedAt: receipt?.endedAt ?? new Date(nowMs).toISOString(),
      links: receipt?.runUrl
        ? [
            {
              label: 'Production run',
              href: receipt.runUrl,
              kind: 'test_run',
            },
          ]
        : [],
      packet,
      file: `ledger:prod-golden-path/${id}`,
    });
  }
  return files;
}

/* ------------------------------------------------------------------ */
/*  Quality-contract observations (JOV-9625 outcome rework)             */
/* ------------------------------------------------------------------ */

export const QUALITY_CONTRACT_OBSERVATIONS_LEDGER_KEY =
  'jovie:certification:v1:quality-contract-observations' as const;
export const QUALITY_CONTRACT_OBSERVATIONS_CONTRACT =
  'jovie.quality-contract-observations/v1' as const;
const OBSERVATIONS_SCHEMA_VERSION = 1 as const;

/** One measured quality-contract observation, from the run's evidence. */
export interface QualityContractObservationRecord {
  readonly contractId: string;
  readonly dimension: string;
  readonly value: number;
  readonly unit: string;
  /** Cumulative sample count across recorded runs. */
  readonly sampleSize: number;
  readonly sourceSha: string;
  readonly recordedAt: string;
}

export interface QualityContractObservationsLedger {
  readonly schemaVersion: typeof OBSERVATIONS_SCHEMA_VERSION;
  readonly contract: typeof QUALITY_CONTRACT_OBSERVATIONS_CONTRACT;
  /** Keyed by `${contractId}:${dimension}`; the latest run's value wins. */
  readonly observations: Readonly<
    Record<string, QualityContractObservationRecord>
  >;
  readonly updatedAt: string;
}

function parseObservationsLedger(
  raw: unknown
): QualityContractObservationsLedger {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      throw new ProdGoldenPathPersistenceError(
        'Quality-contract observations ledger is not valid JSON.'
      );
    }
  }
  if (
    !isRecord(value) ||
    value.schemaVersion !== OBSERVATIONS_SCHEMA_VERSION ||
    value.contract !== QUALITY_CONTRACT_OBSERVATIONS_CONTRACT ||
    !isRecord(value.observations) ||
    !isIso(value.updatedAt)
  ) {
    throw new ProdGoldenPathPersistenceError(
      'Quality-contract observations ledger has an unexpected shape.'
    );
  }
  return value as unknown as QualityContractObservationsLedger;
}

/** Missing observations are disconnected evidence, never a measured zero. */
export async function readQualityContractObservations(
  backend: CertificationRecordBackend
): Promise<QualityContractObservationsLedger | null> {
  const raw = await backend.get(QUALITY_CONTRACT_OBSERVATIONS_LEDGER_KEY);
  return raw === null || raw === undefined
    ? null
    : parseObservationsLedger(raw);
}

/**
 * Fold the run's per-contract observations into the observations ledger so
 * the six quality contracts' `observed` values are populated from evidence
 * instead of staying uncalibrated. The latest run's value wins per
 * `${contractId}:${dimension}`; the sample size accumulates. Recording is
 * idempotent per run and never blocks receipt persistence.
 */
export async function recordQualityContractObservations(input: {
  readonly backend: CertificationRecordBackend;
  readonly receipts: readonly ProdGoldenPathReceipt[];
  readonly recordedAt?: string;
}): Promise<{ readonly recorded: number }> {
  const recordedAt = input.recordedAt ?? new Date().toISOString();
  const incoming = new Map<
    string,
    {
      observation: ProdGoldenPathObservation;
      sourceSha: string;
    }
  >();
  for (const receipt of input.receipts) {
    for (const observation of receipt.observations ?? []) {
      incoming.set(`${observation.contractId}:${observation.dimension}`, {
        observation,
        sourceSha: receipt.sha,
      });
    }
  }
  if (incoming.size === 0) return { recorded: 0 };

  const result = await mutateCertificationRecord<
    QualityContractObservationsLedger,
    { recorded: number }
  >({
    backend: input.backend,
    key: QUALITY_CONTRACT_OBSERVATIONS_LEDGER_KEY,
    initialize: () =>
      input.backend.setIfAbsent(
        QUALITY_CONTRACT_OBSERVATIONS_LEDGER_KEY,
        JSON.stringify({
          schemaVersion: OBSERVATIONS_SCHEMA_VERSION,
          contract: QUALITY_CONTRACT_OBSERVATIONS_CONTRACT,
          observations: {},
          updatedAt: recordedAt,
        }),
        CERTIFICATION_PERSISTENCE_TTL_SECONDS
      ),
    parse: parseObservationsLedger,
    validate: parseObservationsLedger,
    error: message => new ProdGoldenPathPersistenceError(message),
    update: ledger => {
      const observations: Record<string, QualityContractObservationRecord> = {
        ...ledger.observations,
      };
      for (const [key, entry] of incoming) {
        const prior = observations[key];
        observations[key] = {
          contractId: entry.observation.contractId,
          dimension: entry.observation.dimension,
          value: entry.observation.value,
          unit: entry.observation.unit,
          sampleSize: entry.observation.sampleSize + (prior?.sampleSize ?? 0),
          sourceSha: entry.sourceSha,
          recordedAt,
        };
      }
      return {
        ledger: { ...ledger, observations, updatedAt: recordedAt },
        result: { recorded: incoming.size },
      };
    },
  });
  return result;
}

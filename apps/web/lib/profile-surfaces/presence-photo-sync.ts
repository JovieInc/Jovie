import { relativeDate } from '@/lib/format-relative-date';
import {
  getPresenceHandle,
  getPresenceIdentityPhoto,
  getPresencePlatformLabel,
  type PresenceIdentityPhoto,
  type PresenceIdentitySubject,
} from '@/lib/profile-surfaces/presence-identity';

export type PresencePhotoSyncException =
  | 'mismatch'
  | 'stale'
  | 'missing'
  | null;

export type PresencePhotoSyncPhase =
  | 'preview'
  | 'applying'
  | 'recorded'
  | 'failed';

/** No destination network photo-write is wired yet. Keep this explicit. */
export type PresencePhotoWriteCapability = 'unsupported';

export type PresencePhotoSyncRecordStatus = 'recorded' | 'undone';

export interface PresencePhotoSyncPreview {
  readonly destinationLabel: string;
  readonly currentUrl: string | null;
  readonly proposedUrl: string | null;
  readonly exception: PresencePhotoSyncException;
  readonly exceptionLabel: string;
  readonly summary: string;
  readonly canApply: boolean;
  readonly needsRefresh: boolean;
  readonly needsAddPhoto: boolean;
  readonly observedAt: string | null;
  readonly writeCapability: PresencePhotoWriteCapability;
  readonly writeCapabilityLabel: string;
}

export interface PresencePhotoSyncRecord {
  readonly version: 1;
  readonly profileId: string;
  readonly surfaceId: string;
  readonly platform: string;
  readonly destinationLabel: string;
  readonly proposedPhotoUrl: string;
  readonly previousPhotoUrl: string | null;
  readonly status: PresencePhotoSyncRecordStatus;
  readonly writeCapability: PresencePhotoWriteCapability;
  readonly recordedAt: string;
  readonly updatedAt: string;
}

export interface PresencePhotoSyncApplyResult {
  readonly ok: true;
  readonly record: PresencePhotoSyncRecord;
  /** Apply never claims a live destination write happened. */
  readonly destinationWrite: 'not_attempted';
}

export interface PresencePhotoSyncFailure {
  readonly ok: false;
  readonly error: string;
  readonly retryable: true;
}

const STORAGE_KEY = 'jovie:presence-photo-sync:v1';

type LedgerMap = Record<string, PresencePhotoSyncRecord>;

/** Same-realm fallback when localStorage is unavailable (SSR / private mode). */
let memoryLedger: LedgerMap = {};

function httpsUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function staleAgeLabel(observedAt: string | null, now: Date): string | null {
  if (!observedAt) return null;
  const age = relativeDate(observedAt, now);
  return age || null;
}

export function presencePhotoWriteCapability(
  _platform: string
): PresencePhotoWriteCapability {
  // Re-evaluate when a destination write API exists for a platform.
  return 'unsupported';
}

export function presencePhotoWriteCapabilityLabel(
  capability: PresencePhotoWriteCapability
): string {
  switch (capability) {
    case 'unsupported':
      return 'Write unsupported';
  }
}

function recordKey(profileId: string, surfaceId: string): string {
  return `${profileId}:${surfaceId}`;
}

function readLedger(): LedgerMap {
  if (globalThis.localStorage === undefined) {
    return { ...memoryLedger };
  }
  try {
    const raw = globalThis.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...memoryLedger };
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return { ...memoryLedger };
    }
    const next: LedgerMap = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (!isPresencePhotoSyncRecord(value)) continue;
      next[key] = value;
    }
    memoryLedger = next;
    return { ...next };
  } catch {
    return { ...memoryLedger };
  }
}

function writeLedger(map: LedgerMap): void {
  memoryLedger = { ...map };
  if (globalThis.localStorage === undefined) return;
  try {
    globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Quota / private mode — memory ledger still covers this session.
  }
}

function isPresencePhotoSyncRecord(
  value: unknown
): value is PresencePhotoSyncRecord {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Partial<PresencePhotoSyncRecord>;
  return (
    record.version === 1 &&
    typeof record.profileId === 'string' &&
    typeof record.surfaceId === 'string' &&
    typeof record.platform === 'string' &&
    typeof record.destinationLabel === 'string' &&
    typeof record.proposedPhotoUrl === 'string' &&
    (record.previousPhotoUrl === null ||
      typeof record.previousPhotoUrl === 'string') &&
    (record.status === 'recorded' || record.status === 'undone') &&
    record.writeCapability === 'unsupported' &&
    typeof record.recordedAt === 'string' &&
    typeof record.updatedAt === 'string'
  );
}

export function readPresencePhotoSyncRecord(input: {
  readonly profileId: string;
  readonly surfaceId: string;
}): PresencePhotoSyncRecord | null {
  const record = readLedger()[recordKey(input.profileId, input.surfaceId)];
  if (!record || record.status !== 'recorded') return null;
  return record;
}

/**
 * Ready-to-confirm Fix photo preview for a confirmed Presence row.
 * Proposed photo is the Jovie canonical avatar (or an in-rail addition).
 * Current photo is the observed platform identity photo.
 */
export function derivePresencePhotoSyncPreview(input: {
  readonly row: PresenceIdentitySubject;
  readonly artistName: string;
  readonly artistAvatarUrl: string | null | undefined;
  readonly platformPhoto?: PresenceIdentityPhoto | null;
  readonly addedPhotoUrl?: string | null;
  readonly observationRefreshed?: boolean;
  readonly now?: Date;
}): PresencePhotoSyncPreview {
  const now = input.now ?? new Date();
  const writeCapability = presencePhotoWriteCapability(input.row.platform);
  const writeCapabilityLabel =
    presencePhotoWriteCapabilityLabel(writeCapability);
  const platformLabel = getPresencePlatformLabel(input.row);
  const handle = getPresenceHandle(input.row);
  const destinationLabel = [platformLabel, handle].filter(Boolean).join(' · ');
  const photo =
    input.platformPhoto ?? getPresenceIdentityPhoto(input.row) ?? null;
  const currentUrl = httpsUrl(photo?.url);
  const canonicalUrl = httpsUrl(input.artistAvatarUrl);
  const addedUrl = httpsUrl(input.addedPhotoUrl);
  const proposedUrl = addedUrl ?? canonicalUrl;
  const observedAt = photo?.observedAt ?? null;
  const age = staleAgeLabel(observedAt, now);

  if (!proposedUrl) {
    return {
      destinationLabel,
      currentUrl,
      proposedUrl: null,
      exception: 'missing',
      exceptionLabel: 'Missing source',
      summary: 'No canonical photo. Add it here, then Apply.',
      canApply: false,
      needsRefresh: false,
      needsAddPhoto: true,
      observedAt,
      writeCapability,
      writeCapabilityLabel,
    };
  }

  if (photo?.freshness === 'stale' && !input.observationRefreshed) {
    return {
      destinationLabel,
      currentUrl,
      proposedUrl,
      exception: 'stale',
      exceptionLabel: age ? `Stale · ${age}` : 'Stale',
      summary: 'Observation stale. Refresh in place, then Apply.',
      canApply: false,
      needsRefresh: true,
      needsAddPhoto: false,
      observedAt,
      writeCapability,
      writeCapabilityLabel,
    };
  }

  const mismatched = !currentUrl || currentUrl !== proposedUrl;
  if (mismatched) {
    return {
      destinationLabel,
      currentUrl,
      proposedUrl,
      exception: 'mismatch',
      exceptionLabel: 'Mismatch',
      summary:
        'At a glance: proposed photo, destination, exception. One Apply.',
      canApply: true,
      needsRefresh: false,
      needsAddPhoto: false,
      observedAt,
      writeCapability,
      writeCapabilityLabel,
    };
  }

  return {
    destinationLabel,
    currentUrl,
    proposedUrl,
    exception: null,
    exceptionLabel: 'Matched',
    summary: 'Photos already match. Close when done.',
    canApply: false,
    needsRefresh: false,
    needsAddPhoto: false,
    observedAt,
    writeCapability,
    writeCapabilityLabel,
  };
}

export function canOfferPresencePhotoSync(row: {
  readonly rowType: string;
  readonly kind: string;
  readonly id: string;
  readonly qualificationStatus?: string | null;
}): boolean {
  return (
    row.rowType === 'surface' &&
    row.kind !== 'jovie' &&
    !row.id.startsWith('preview:') &&
    row.qualificationStatus === 'qualified'
  );
}

/**
 * Persist a reversible Apply decision locally. Does not write to the
 * destination network — writeCapability stays honest until a real writer exists.
 */
export async function applyPresencePhotoSync(input: {
  readonly profileId: string;
  readonly surfaceId: string;
  readonly platform: string;
  readonly destinationLabel: string;
  readonly proposedPhotoUrl: string;
  readonly previousPhotoUrl: string | null;
  readonly delayMs?: number;
  readonly fail?: boolean;
}): Promise<PresencePhotoSyncApplyResult | PresencePhotoSyncFailure> {
  const delayMs = input.delayMs ?? 400;
  if (delayMs > 0) {
    await new Promise<void>(resolve => {
      globalThis.setTimeout(resolve, delayMs);
    });
  }
  if (input.fail) {
    return {
      ok: false,
      error: 'Could not save this photo sync. Retry in place.',
      retryable: true,
    };
  }

  const now = new Date().toISOString();
  const existing = readLedger()[recordKey(input.profileId, input.surfaceId)];
  const record: PresencePhotoSyncRecord = {
    version: 1,
    profileId: input.profileId,
    surfaceId: input.surfaceId,
    platform: input.platform,
    destinationLabel: input.destinationLabel,
    proposedPhotoUrl: input.proposedPhotoUrl,
    previousPhotoUrl: input.previousPhotoUrl,
    status: 'recorded',
    writeCapability: presencePhotoWriteCapability(input.platform),
    recordedAt: existing?.recordedAt ?? now,
    updatedAt: now,
  };
  const ledger = readLedger();
  ledger[recordKey(input.profileId, input.surfaceId)] = record;
  writeLedger(ledger);
  return { ok: true, record, destinationWrite: 'not_attempted' };
}

export async function undoPresencePhotoSync(input: {
  readonly profileId: string;
  readonly surfaceId: string;
  readonly delayMs?: number;
  readonly fail?: boolean;
}): Promise<
  | { readonly ok: true; readonly record: PresencePhotoSyncRecord | null }
  | PresencePhotoSyncFailure
> {
  const delayMs = input.delayMs ?? 250;
  if (delayMs > 0) {
    await new Promise<void>(resolve => {
      globalThis.setTimeout(resolve, delayMs);
    });
  }
  if (input.fail) {
    return {
      ok: false,
      error: 'Could not undo this photo sync. Retry in place.',
      retryable: true,
    };
  }
  const key = recordKey(input.profileId, input.surfaceId);
  const ledger = readLedger();
  const existing = ledger[key];
  if (!existing) return { ok: true, record: null };
  const record: PresencePhotoSyncRecord = {
    ...existing,
    status: 'undone',
    updatedAt: new Date().toISOString(),
  };
  ledger[key] = record;
  writeLedger(ledger);
  return { ok: true, record };
}

/** Test helper — clears the durable ledger. */
export function resetPresencePhotoSyncLedgerForTests(): void {
  memoryLedger = {};
  if (globalThis.localStorage === undefined) return;
  globalThis.localStorage.removeItem(STORAGE_KEY);
}

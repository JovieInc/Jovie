import type {
  AUDIO_VERSION_ROLES,
  WorkRef,
  WorkVersionStackView,
  WorkVersionView,
} from '@/lib/library/version-stacks';
import type { CreateVersionFromBlobInput } from '@/lib/library/version-stacks-contract';

/**
 * Pure rules for adding an audio version from the Files tab: role choices,
 * stem parents, form validation, the POST body and how each server answer
 * reads. No I/O, so every branch is unit tested.
 */

export type AddVersionRole = (typeof AUDIO_VERSION_ROLES)[number];

/** Picker order: the common takes first, stems last. */
export const ADD_VERSION_ROLE_OPTIONS: readonly {
  readonly value: AddVersionRole;
  readonly label: string;
}[] = [
  { value: 'mix', label: 'Mix' },
  { value: 'master', label: 'Master' },
  { value: 'instrumental', label: 'Instrumental' },
  { value: 'acapella', label: 'Acapella' },
  { value: 'edit', label: 'Edit' },
  { value: 'stem', label: 'Stem' },
];

/** Same cap as the contract's `stemLabel` (64 characters). */
export const STEM_LABEL_MAX_LENGTH = 64;

export function isAddVersionRole(value: string): value is AddVersionRole {
  return ADD_VERSION_ROLE_OPTIONS.some(option => option.value === value);
}

function roleLabel(role: string): string {
  return (
    ADD_VERSION_ROLE_OPTIONS.find(option => option.value === role)?.label ??
    role.charAt(0).toUpperCase() + role.slice(1)
  );
}

export interface StemParentOption {
  readonly value: string;
  readonly label: string;
}

function parentCandidates(
  view: WorkVersionStackView | null | undefined
): readonly WorkVersionView[] {
  if (view?.source !== 'stack') return [];
  return view.groups
    .map(group => group.version)
    .filter(
      version =>
        !version.implicit &&
        version.kind === 'audio' &&
        version.role !== 'stem' &&
        version.parentVersionId === null
    );
}

/** Top-level stored audio versions a stem may hang under, newest first. */
export function stemParentOptions(
  view: WorkVersionStackView | null | undefined
): readonly StemParentOption[] {
  return parentCandidates(view).map(version => ({
    value: version.id,
    label: `v${version.versionNumber} · ${roleLabel(version.role)}`,
  }));
}

/** The current master, else the newest mix, else the newest parent. */
export function defaultStemParentId(
  view: WorkVersionStackView | null | undefined
): string | null {
  const candidates = parentCandidates(view);
  const pick =
    candidates.find(version => version.isMaster) ??
    candidates.find(version => version.role === 'mix') ??
    candidates[0];
  return pick?.id ?? null;
}

export interface AddVersionFields {
  readonly role: AddVersionRole;
  readonly stemLabel: string;
  readonly parentVersionId: string | null;
}

export type AddVersionValidation =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly field: 'stemLabel' | 'parentVersionId';
      readonly message: string;
    };

/** Stems need a label and a parent; every other role needs neither. */
export function validateAddVersion(
  fields: AddVersionFields
): AddVersionValidation {
  if (fields.role !== 'stem') return { ok: true };
  const label = fields.stemLabel.trim();
  if (!label) {
    return { ok: false, field: 'stemLabel', message: 'Name This Stem' };
  }
  if (label.length > STEM_LABEL_MAX_LENGTH) {
    return {
      ok: false,
      field: 'stemLabel',
      message: `Keep Stem Names Under ${STEM_LABEL_MAX_LENGTH} Characters`,
    };
  }
  if (!fields.parentVersionId) {
    return {
      ok: false,
      field: 'parentVersionId',
      message: 'Choose a Version for This Stem',
    };
  }
  return { ok: true };
}

export interface AddVersionPayloadInput extends AddVersionFields {
  readonly workRef: WorkRef;
  readonly checksumSha256: string;
  readonly durationMs: number | null;
  readonly blobUrl: string;
  readonly blobPathname: string;
  readonly fileName: string;
  readonly fileMimeType: string;
}

/**
 * The `createVersionFromBlobSchema` body. Files uploaded here are always
 * recorded audio; only stems carry a label and a parent.
 */
export function buildAddVersionPayload(
  input: AddVersionPayloadInput
): CreateVersionFromBlobInput {
  const isStem = input.role === 'stem';
  const durationMs =
    input.durationMs !== null &&
    Number.isFinite(input.durationMs) &&
    input.durationMs > 0
      ? Math.round(input.durationMs)
      : null;
  return {
    workType: input.workRef.workType,
    workId: input.workRef.workId,
    role: input.role,
    stemLabel: isStem ? input.stemLabel.trim() : null,
    parentVersionId: isStem ? input.parentVersionId : null,
    origin: 'recorded',
    checksumSha256: input.checksumSha256.toLowerCase(),
    durationMs,
    blobUrl: input.blobUrl,
    blobPathname: input.blobPathname,
    fileName: input.fileName,
    fileMimeType: input.fileMimeType,
  };
}

export type AddVersionResult =
  | { readonly kind: 'created'; readonly versionNumber: number }
  | { readonly kind: 'duplicate'; readonly versionNumber: number }
  | { readonly kind: 'error'; readonly message: string };

const CONFLICT_MESSAGES: Record<string, string> = {
  storage_key_in_use: 'This Upload Is Already Saved as a Version',
  stack_full: 'This Work Has Reached Its Version Limit',
};

export const ADD_VERSION_FALLBACK_ERROR = 'Version Was Not Saved';

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Reads the POST answer; anything unexpected becomes a quiet error. */
export function addVersionResultFromResponse(
  status: number,
  body: unknown
): AddVersionResult {
  const record =
    body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  if (status >= 200 && status < 300) {
    const version = record.version as { versionNumber?: unknown } | undefined;
    const versionNumber = version?.versionNumber;
    if (typeof versionNumber === 'number' && Number.isInteger(versionNumber)) {
      return record.created === false
        ? { kind: 'duplicate', versionNumber }
        : { kind: 'created', versionNumber };
    }
    return { kind: 'error', message: ADD_VERSION_FALLBACK_ERROR };
  }
  const code = readString(record.code);
  if (status === 409) {
    return {
      kind: 'error',
      message: (code && CONFLICT_MESSAGES[code]) ?? ADD_VERSION_FALLBACK_ERROR,
    };
  }
  return {
    kind: 'error',
    message: readString(record.error) ?? ADD_VERSION_FALLBACK_ERROR,
  };
}

/** The one line shown under the form after a save. */
export function addVersionResultMessage(result: AddVersionResult): string {
  if (result.kind === 'created') return `Saved as v${result.versionNumber}`;
  if (result.kind === 'duplicate') {
    return `Already Saved as v${result.versionNumber}`;
  }
  return result.message;
}

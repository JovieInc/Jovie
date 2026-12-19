import {
  BANNED_ASSETS,
  type BannedAssetConfig,
  findBannedAsset,
} from '../media/marketing-asset/banned';
import {
  type ImageModelId,
  MIN_REFS_PER_CALL,
  type PickedRef,
  refBudgetFor,
  refLimitFor,
} from './ref-picker';
import type { Kit } from './schema';
import {
  partElementIds,
  SHOT_PART_ELEMENT_TYPES,
  SHOT_SPEC_PARTS,
  type ShotSpec,
} from './shot-spec';

export type KitPreCheckCode =
  | 'kit-mismatch'
  | 'unresolved-part'
  | 'element-type-mismatch'
  | 'avoid-element'
  | 'too-many-characters'
  | 'ref-count-over-limit'
  | 'ref-count-below-minimum'
  | 'ref-not-in-kit'
  | 'banned-asset';

export interface KitPreCheckFinding {
  readonly code: KitPreCheckCode;
  readonly message: string;
}

function refFileName(url: string): string {
  const { pathname } = new URL(url);
  const name = pathname.slice(pathname.lastIndexOf('/') + 1);
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/**
 * Deterministic gate run before any model call. An empty result means the
 * shot may be generated; any finding blocks it.
 */
export function runKitPreChecks(input: {
  kit: Kit;
  spec: ShotSpec;
  modelId: ImageModelId;
  refs: readonly PickedRef[];
  banned?: BannedAssetConfig;
}): readonly KitPreCheckFinding[] {
  const { kit, spec, modelId, refs } = input;
  const banned = input.banned ?? BANNED_ASSETS;
  const findings: KitPreCheckFinding[] = [];
  const byId = new Map(kit.elements.map(element => [element.id, element]));

  if (spec.kitId !== kit.id) {
    findings.push({
      code: 'kit-mismatch',
      message: `shot spec targets kit ${spec.kitId}, not ${kit.id}`,
    });
  }

  for (const part of SHOT_SPEC_PARTS) {
    for (const id of partElementIds(spec.parts[part])) {
      const element = byId.get(id);
      if (!element) {
        findings.push({
          code: 'unresolved-part',
          message: `${part} references ${id}, which is not pinned in kit ${kit.id}`,
        });
        continue;
      }
      if (!SHOT_PART_ELEMENT_TYPES[part].includes(element.type)) {
        findings.push({
          code: 'element-type-mismatch',
          message: `${part} cannot use ${element.type} element ${id}`,
        });
      }
      if (element.tags.includes('avoid')) {
        findings.push({
          code: 'avoid-element',
          message: `${id} is tagged avoid and cannot appear in a shot`,
        });
      }
      const bannedReason = findBannedAsset(
        { fileName: element.provenance.originAssetId, title: id, sha256: '' },
        banned
      );
      if (bannedReason) {
        findings.push({
          code: 'banned-asset',
          message: `${id}: ${bannedReason}`,
        });
      }
    }
  }

  const limit = refLimitFor(modelId);
  const characters = partElementIds(spec.parts.character).length;
  if (limit.maxCharacters !== undefined && characters > limit.maxCharacters) {
    findings.push({
      code: 'too-many-characters',
      message: `${limit.label} accepts at most ${limit.maxCharacters} characters per call; the shot has ${characters}`,
    });
  }

  const budget = refBudgetFor(modelId);
  if (refs.length > budget) {
    findings.push({
      code: 'ref-count-over-limit',
      message: `${refs.length} refs exceeds the ${budget}-ref budget for ${limit.label}`,
    });
  }
  if (refs.length < MIN_REFS_PER_CALL) {
    findings.push({
      code: 'ref-count-below-minimum',
      message: `${refs.length} refs is below the ${MIN_REFS_PER_CALL}-ref minimum`,
    });
  }

  for (const ref of refs) {
    const element = byId.get(ref.elementId);
    const pinned =
      element?.version === ref.elementVersion &&
      element.canonicalRefs.some(candidate => candidate.url === ref.url);
    if (!pinned) {
      findings.push({
        code: 'ref-not-in-kit',
        message: `${ref.url} is not a canonical ref of ${ref.elementId}@${ref.elementVersion} in kit ${kit.id}`,
      });
    }
    const bannedReason = findBannedAsset(
      { fileName: refFileName(ref.url), sha256: ref.sha256 ?? '' },
      banned
    );
    if (bannedReason) {
      findings.push({
        code: 'banned-asset',
        message: `${ref.url}: ${bannedReason}`,
      });
    }
  }

  return findings;
}

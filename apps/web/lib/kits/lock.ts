import {
  contentDigest,
  type KitElementInput,
  type KitPin,
  kitElementSchema,
  kitSchema,
  type LockedKit,
  type LockedKitElement,
  VISUAL_ELEMENT_KINDS,
} from './schema';

export type KitLockFailure =
  | { reason: 'invalid-kit'; issues: readonly string[] }
  | { reason: 'duplicate-element'; elementId: string }
  | { reason: 'missing-refs'; elementId: string }
  | { reason: 'duplicate-ref'; elementId: string; sha256: string };

export type KitLockResult =
  | { ok: true; kit: LockedKit }
  | ({ ok: false } & KitLockFailure);

export type KitRevisionResult =
  | KitLockResult
  | { ok: false; reason: 'unknown-element' | 'version-skip' | 'kind-change' };

function elementDigest(element: KitElementInput): string {
  return contentDigest(element);
}

function freezeElement(element: KitElementInput): LockedKitElement {
  return Object.freeze({
    ...element,
    refs: Object.freeze(element.refs.map(ref => Object.freeze({ ...ref }))),
    source: element.source ? Object.freeze({ ...element.source }) : null,
    digest: elementDigest(element),
  });
}

function kitDigest(
  kit: Omit<LockedKit, 'digest' | 'elements'>,
  elements: readonly LockedKitElement[]
): string {
  return contentDigest({
    id: kit.id,
    ownerId: kit.ownerId,
    version: kit.version,
    name: kit.name,
    elements: elements.map(element => [
      element.id,
      element.version,
      element.digest,
    ]),
  });
}

/**
 * Validates and freezes a kit. A locked kit is immutable: changing any element
 * means {@link reviseKitElement}, which mints the next kit version.
 */
export function lockKit(input: unknown): KitLockResult {
  const parsed = kitSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      reason: 'invalid-kit',
      issues: parsed.error.issues.map(
        issue => `${issue.path.join('.')}: ${issue.message}`
      ),
    };
  }

  const seen = new Set<string>();
  for (const element of parsed.data.elements) {
    if (seen.has(element.id)) {
      return { ok: false, reason: 'duplicate-element', elementId: element.id };
    }
    seen.add(element.id);
    if (VISUAL_ELEMENT_KINDS.has(element.kind) && element.refs.length === 0) {
      return { ok: false, reason: 'missing-refs', elementId: element.id };
    }
    const shas = new Set<string>();
    for (const ref of element.refs) {
      if (shas.has(ref.sha256)) {
        return {
          ok: false,
          reason: 'duplicate-ref',
          elementId: element.id,
          sha256: ref.sha256,
        };
      }
      shas.add(ref.sha256);
    }
  }

  const { elements: rawElements, ...meta } = parsed.data;
  const elements = Object.freeze(rawElements.map(freezeElement));
  return {
    ok: true,
    kit: Object.freeze({
      ...meta,
      elements,
      digest: kitDigest(meta, elements),
    }),
  };
}

/** Replaces one element with its next version and returns the next kit version. */
export function reviseKitElement(
  kit: LockedKit,
  next: unknown
): KitRevisionResult {
  const parsed = kitElementSchema.safeParse(next);
  if (!parsed.success) {
    return {
      ok: false,
      reason: 'invalid-kit',
      issues: parsed.error.issues.map(
        issue => `${issue.path.join('.')}: ${issue.message}`
      ),
    };
  }
  const current = kit.elements.find(element => element.id === parsed.data.id);
  if (!current) return { ok: false, reason: 'unknown-element' };
  if (current.kind !== parsed.data.kind)
    return { ok: false, reason: 'kind-change' };
  if (parsed.data.version !== current.version + 1) {
    return { ok: false, reason: 'version-skip' };
  }

  return lockKit({
    id: kit.id,
    ownerId: kit.ownerId,
    version: kit.version + 1,
    name: kit.name,
    elements: kit.elements.map(({ digest: _digest, ...element }) =>
      element.id === parsed.data.id ? parsed.data : element
    ),
  });
}

export function pinKit(kit: LockedKit): KitPin {
  return Object.freeze({
    kitId: kit.id,
    version: kit.version,
    digest: kit.digest,
  });
}

/**
 * Recomputes every digest so a kit edited in storage, or a pin pointing at a
 * different version, is refused before any generation.
 */
export function findKitDrift(kit: LockedKit, pin: KitPin): readonly string[] {
  const drift: string[] = [];
  if (pin.kitId !== kit.id)
    drift.push(`pinned kit ${pin.kitId} is not ${kit.id}`);
  if (pin.version !== kit.version) {
    drift.push(`pinned version ${pin.version} is not ${kit.version}`);
  }
  for (const { digest, ...element } of kit.elements) {
    if (elementDigest(element as KitElementInput) !== digest) {
      drift.push(`element ${element.id} changed after lock`);
    }
  }
  const { digest, elements, ...meta } = kit;
  if (kitDigest(meta, elements) !== digest || pin.digest !== digest) {
    drift.push('kit digest does not match its pin');
  }
  return drift;
}

import {
  type Kit,
  type KitElement,
  kitElementSchema,
  kitSchema,
} from './schema';

export type KitElementDraft = Omit<KitElement, 'version' | 'lockedAt'>;
export type KitElementChanges = Partial<
  Pick<KitElement, 'canonicalRefs' | 'spec' | 'tags' | 'provenance'>
>;

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

function finalize(element: KitElement): KitElement {
  const parsed = kitElementSchema.parse(element);
  return parsed.lockedAt === null ? parsed : deepFreeze(parsed);
}

export function elementKey(element: Pick<KitElement, 'id' | 'version'>) {
  return `${element.id}@${element.version}`;
}

/** Creates version 1 of a new, unlocked element. */
export function createElement(draft: KitElementDraft): KitElement {
  return finalize({ ...draft, version: 1, lockedAt: null });
}

/** Locks an element version. A locked version never changes again. */
export function lockElement(element: KitElement, at: Date): KitElement {
  if (element.lockedAt !== null) {
    throw new Error(`${elementKey(element)} is already locked`);
  }
  return finalize({ ...element, lockedAt: at.toISOString() });
}

/**
 * Applies changes. An unlocked element is edited in place at its current
 * version; a locked element yields the next version, unlocked, and the locked
 * original is left untouched.
 */
export function reviseElement(
  element: KitElement,
  changes: KitElementChanges
): KitElement {
  const next = { ...element, ...changes };
  if (element.lockedAt === null) return finalize(next);
  return finalize({ ...next, version: element.version + 1, lockedAt: null });
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map(
        key =>
          `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`
      )
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export interface KitElementStore {
  put(element: KitElement): KitElement;
  get(id: string, version: number): KitElement | undefined;
  latest(id: string): KitElement | undefined;
}

/**
 * In-memory version registry. Rejects any write that would change the content
 * of a locked id@version, which is how storage adapters must behave too.
 */
export function createElementStore(): KitElementStore {
  const versions = new Map<string, KitElement>();
  return {
    put(element) {
      const parsed = finalize(element);
      const key = elementKey(parsed);
      const existing = versions.get(key);
      if (
        existing !== undefined &&
        existing.lockedAt !== null &&
        stableStringify(existing) !== stableStringify(parsed)
      ) {
        throw new Error(
          `${key} is locked; changes must be saved as a new version`
        );
      }
      versions.set(key, parsed);
      return parsed;
    },
    get(id, version) {
      return versions.get(`${id}@${version}`);
    },
    latest(id) {
      let found: KitElement | undefined;
      for (const element of versions.values()) {
        if (element.id === id && (!found || element.version > found.version)) {
          found = element;
        }
      }
      return found;
    },
  };
}

/** Pins a locked element version in the kit, replacing any earlier pin. */
export function pinElement(kit: Kit, element: KitElement): Kit {
  const replaces = kit.elements.some(pinned => pinned.id === element.id);
  return finalizeKit({
    ...kit,
    elements: replaces
      ? kit.elements.map(pinned =>
          pinned.id === element.id ? element : pinned
        )
      : [...kit.elements, element],
  });
}

function finalizeKit(kit: Kit): Kit {
  return deepFreeze(kitSchema.parse(kit));
}

export function createKit(input: {
  id: string;
  name: string;
  elements: readonly KitElement[];
}): Kit {
  return finalizeKit({ ...input, elements: [...input.elements] });
}

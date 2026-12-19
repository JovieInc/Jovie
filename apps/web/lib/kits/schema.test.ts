import { describe, expect, it } from 'vitest';
import { AT, draft } from './__fixtures__/kit-test-helpers';
import { kitElementSchema, kitSchema } from './schema';
import {
  createElement,
  createElementStore,
  createKit,
  lockElement,
  pinElement,
  reviseElement,
} from './versioning';

describe('kit schema', () => {
  it('accepts a valid element and rejects unknown types, tags and fields', () => {
    const element = { ...draft(), version: 1, lockedAt: null };
    expect(kitElementSchema.parse(element)).toEqual(element);
    expect(
      kitElementSchema.safeParse({ ...element, type: 'hair' }).success
    ).toBe(false);
    expect(
      kitElementSchema.safeParse({ ...element, tags: ['mood'] }).success
    ).toBe(false);
    expect(kitElementSchema.safeParse({ ...element, extra: 1 }).success).toBe(
      false
    );
    expect(kitElementSchema.safeParse({ ...element, version: 0 }).success).toBe(
      false
    );
    expect(
      kitElementSchema.safeParse({ ...element, version: 1.5 }).success
    ).toBe(false);
    expect(
      kitElementSchema.safeParse({
        ...element,
        provenance: { source: 'scraped', originAssetId: 'x' },
      }).success
    ).toBe(false);
  });

  it('rejects duplicate ref URLs, invalid URLs and bad hashes', () => {
    const element = { ...draft(), version: 1, lockedAt: null };
    const ref = element.canonicalRefs[0];
    expect(
      kitElementSchema.safeParse({ ...element, canonicalRefs: [ref, ref] })
        .success
    ).toBe(false);
    expect(
      kitElementSchema.safeParse({
        ...element,
        canonicalRefs: [{ url: 'not a url', view: 'front' }],
      }).success
    ).toBe(false);
    expect(
      kitElementSchema.safeParse({
        ...element,
        canonicalRefs: [{ ...ref, sha256: 'abc' }],
      }).success
    ).toBe(false);
    expect(
      kitElementSchema.safeParse({
        ...element,
        canonicalRefs: [{ ...ref, sha256: 'a'.repeat(64) }],
      }).success
    ).toBe(true);
    for (const sha256 of [`x${'a'.repeat(64)}`, `${'a'.repeat(64)}x`]) {
      expect(
        kitElementSchema.safeParse({
          ...element,
          canonicalRefs: [{ ...ref, sha256 }],
        }).success
      ).toBe(false);
    }
    expect(
      kitElementSchema.safeParse({ ...element, canonicalRefs: [ref, ref] })
        .error?.issues
    ).toEqual([
      expect.objectContaining({
        code: 'custom',
        path: ['canonicalRefs'],
        message: 'canonical ref URLs must be unique within an element',
      }),
    ]);
    expect(
      kitElementSchema.safeParse({
        ...element,
        canonicalRefs: [{ ...ref, view: '  ' }],
      }).success
    ).toBe(false);
  });

  it('reports kit issues at the offending path', () => {
    const lockedElement = lockElement(createElement(draft()), AT);
    expect(
      kitSchema.safeParse({
        id: 'k',
        name: 'K',
        elements: [lockedElement, lockedElement],
      }).error?.issues
    ).toEqual([
      expect.objectContaining({
        code: 'custom',
        path: ['elements'],
        message: 'a kit pins exactly one version of each element',
      }),
    ]);
    expect(
      kitSchema.safeParse({
        id: 'k',
        name: 'K',
        elements: [lockedElement, createElement(draft({ id: 'b' }))],
      }).error?.issues
    ).toEqual([
      expect.objectContaining({
        code: 'custom',
        path: ['elements', 1, 'lockedAt'],
        message: 'kit element b@1 must be locked before it is pinned',
      }),
    ]);
    expect(
      kitElementSchema.safeParse({ ...lockedElement, spec: '' }).error?.issues
    ).toEqual([
      expect.objectContaining({
        code: 'custom',
        path: ['spec'],
        message: 'a locked element needs a spec',
      }),
    ]);
  });

  it('requires a spec once locked', () => {
    expect(() => lockElement(createElement(draft({ spec: ' ' })), AT)).toThrow(
      /locked element needs a spec/
    );
    expect(createElement(draft({ spec: '' })).spec).toBe('');
  });

  it('requires a kit to pin one locked version per element', () => {
    const lockedElement = lockElement(createElement(draft()), AT);
    expect(() =>
      kitSchema.parse({
        id: 'k',
        name: 'K',
        elements: [lockedElement, lockedElement],
      })
    ).toThrow(/exactly one version/);
    expect(() =>
      kitSchema.parse({
        id: 'k',
        name: 'K',
        elements: [createElement(draft())],
      })
    ).toThrow(/outfit:denim@1 must be locked/);
    expect(
      kitSchema.parse({ id: 'k', name: 'K', elements: [lockedElement] })
        .elements
    ).toHaveLength(1);
  });
});

describe('versioning', () => {
  it('creates version 1, unlocked', () => {
    const element = createElement(draft());
    expect(element.version).toBe(1);
    expect(element.lockedAt).toBeNull();
    expect(Object.isFrozen(element)).toBe(false);
  });

  it('locks once and freezes the locked version deeply', () => {
    const element = lockElement(createElement(draft()), AT);
    expect(element.lockedAt).toBe(AT.toISOString());
    expect(Object.isFrozen(element)).toBe(true);
    expect(Object.isFrozen(element.canonicalRefs[0])).toBe(true);
    expect(Object.isFrozen(element.provenance)).toBe(true);
    expect(() => lockElement(element, AT)).toThrow(
      'outfit:denim@1 is already locked'
    );
    expect(() => {
      (element as { spec: string }).spec = 'mutated';
    }).toThrow(TypeError);
  });

  it('edits an unlocked element in place at its version', () => {
    const element = createElement(draft());
    const revised = reviseElement(element, { spec: 'washed denim' });
    expect(revised.version).toBe(1);
    expect(revised.spec).toBe('washed denim');
    expect(revised.lockedAt).toBeNull();
  });

  it('turns a change to a locked element into a new unlocked version', () => {
    const v1 = lockElement(createElement(draft()), AT);
    const v2 = reviseElement(v1, { spec: 'washed denim', tags: ['avoid'] });
    expect(v2).toMatchObject({
      version: 2,
      lockedAt: null,
      spec: 'washed denim',
      tags: ['avoid'],
    });
    expect(v1).toMatchObject({
      version: 1,
      spec: 'raw denim jacket',
      tags: ['style'],
    });
    expect(v1.lockedAt).toBe(AT.toISOString());
  });

  it('store rejects changed content under a locked id@version', () => {
    const store = createElementStore();
    const v1 = store.put(lockElement(createElement(draft()), AT));
    expect(store.put(v1)).toEqual(v1);
    expect(() => store.put({ ...v1, spec: 'sneaky edit' })).toThrow(
      'outfit:denim@1 is locked; changes must be saved as a new version'
    );
    expect(() =>
      store.put({ ...v1, lockedAt: '2026-12-03T00:00:00.000Z' })
    ).toThrow(/is locked/);
    const v2 = store.put(reviseElement(v1, { spec: 'washed denim' }));
    expect(store.get('outfit:denim', 1)?.spec).toBe('raw denim jacket');
    expect(store.get('outfit:denim', 2)).toEqual(v2);
    expect(store.get('outfit:denim', 3)).toBeUndefined();
    expect(store.latest('outfit:denim')?.version).toBe(2);
    expect(store.latest('missing')).toBeUndefined();
  });

  it('store lets an unlocked version be edited and then locked', () => {
    const store = createElementStore();
    const draftElement = store.put(createElement(draft()));
    const edited = store.put(reviseElement(draftElement, { spec: 'edited' }));
    expect(store.get('outfit:denim', 1)).toEqual(edited);
    const lockedElement = store.put(lockElement(edited, AT));
    expect(store.get('outfit:denim', 1)?.lockedAt).toBe(lockedElement.lockedAt);
  });

  it('store.latest picks the highest version regardless of insertion order', () => {
    const store = createElementStore();
    const v1 = lockElement(createElement(draft()), AT);
    const v2 = lockElement(reviseElement(v1, { spec: 'v2' }), AT);
    store.put(v2);
    store.put(v1);
    store.put(lockElement(createElement(draft({ id: 'outfit:other' })), AT));
    expect(store.latest('outfit:denim')?.version).toBe(2);
  });

  it('pins element versions, replacing the earlier pin in place', () => {
    const v1 = lockElement(createElement(draft()), AT);
    const other = lockElement(
      createElement(draft({ id: 'prop:mic', type: 'prop' })),
      AT
    );
    const kit = createKit({ id: 'k', name: 'K', elements: [v1, other] });
    expect(Object.isFrozen(kit.elements[0])).toBe(true);
    const v2 = lockElement(reviseElement(v1, { spec: 'v2' }), AT);
    const repinned = pinElement(kit, v2);
    expect(repinned.elements.map(e => `${e.id}@${e.version}`)).toEqual([
      'outfit:denim@2',
      'prop:mic@1',
    ]);
    expect(kit.elements[0]?.version).toBe(1);
    const added = pinElement(
      createKit({ id: 'k', name: 'K', elements: [other] }),
      v1
    );
    expect(added.elements.map(e => e.id)).toEqual(['prop:mic', 'outfit:denim']);
    expect(() => pinElement(kit, reviseElement(v1, { spec: 'x' }))).toThrow(
      /must be locked/
    );
  });
});

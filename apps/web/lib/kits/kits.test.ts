import { describe, expect, it } from 'vitest';
import virtualModels from '../../../../canon/virtual-models.json';
import {
  EVAL_KIT,
  REF_PICKER_EVAL_CASES,
} from './__fixtures__/ref-picker-evals';
import { runKitPreChecks } from './checks';
import { assembleShotPrompt } from './prompt';
import {
  buildGenerationProvenance,
  generationProvenanceSchema,
  hashPrompt,
} from './provenance';
import {
  IMAGE_MODEL_REF_LIMITS,
  type ImageModelId,
  pickRefs,
  rankShotRefs,
  refBudgetFor,
} from './ref-picker';
import { kitElementSchema, kitSchema } from './schema';
import {
  defaultModelRefUrl,
  loadCastingBoard,
  seedModelElement,
  seedModelElements,
} from './seed';
import {
  assertWorldCoherenceParts,
  buildShotSpec,
  resolveShotElements,
  type ShotSpecInput,
  shotSpecSchema,
} from './shot-spec';
import {
  createElement,
  createElementStore,
  createKit,
  type KitElementDraft,
  lockElement,
  pinElement,
  reviseElement,
} from './versioning';

const AT = new Date('2026-12-02T10:00:00.000Z');

const draft = (overrides: Partial<KitElementDraft> = {}): KitElementDraft => ({
  id: 'outfit:denim',
  type: 'outfit',
  canonicalRefs: [
    { url: 'https://refs.jov.ie/denim/front.png', view: 'front' },
  ],
  spec: 'raw denim jacket',
  tags: ['style'],
  provenance: { source: 'generated', originAssetId: 'asset_1' },
  ...overrides,
});

const board = () => structuredClone(loadCastingBoard());

const baseSpec = (overrides: Partial<ShotSpecInput['parts']> = {}) =>
  buildShotSpec({
    kitId: EVAL_KIT.id,
    parts: {
      character: { kind: 'elements', elementIds: ['model:C02'] },
      wardrobe: { kind: 'elements', elementIds: ['outfit:cropped-leather'] },
      environment: { kind: 'elements', elementIds: ['location:live-room'] },
      props: { kind: 'none' },
      activity: { kind: 'ask' },
      lighting: { kind: 'elements', elementIds: ['style:neon-key'] },
      ...overrides,
    },
    ask: { activity: 'singing', copy: 'Out now' },
  });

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

describe('seed from casting board', () => {
  it('seeds every active model as a locked model element with four views', () => {
    const elements = seedModelElements();
    const canonModels = virtualModels.models;
    expect(elements.map(e => e.id)).toEqual(
      canonModels.map(m => `model:${m.id}`)
    );
    const c01 = elements[0];
    expect(c01).toMatchObject({
      type: 'model',
      version: 1,
      lockedAt: '2026-09-29T00:00:00.000Z',
      tags: ['subject'],
      provenance: {
        source: 'imported',
        originAssetId: 'canon/virtual-models.json#C01',
      },
    });
    expect(c01?.canonicalRefs).toEqual([
      { url: 'virtual-model://C01/portrait', view: 'portrait' },
      { url: 'virtual-model://C01/three-quarter', view: 'three-quarter' },
      { url: 'virtual-model://C01/full-body-front', view: 'full-body-front' },
      { url: 'virtual-model://C01/profile', view: 'profile' },
    ]);
    expect(c01?.spec).toBe(
      'woman, 26, 168 cm. build: lean athletic, ~18% body fat. hair: black, chin-length blunt bob, hot-pink underlayer. eyes: dark brown, almond, slight upturn. face: oval, high cheekbones, small straight nose, full lower lip. traits: stacked silver ear cuffs, left ear; playful smirk. constraints: no septum or bull-ring; at most one subtle side-nostril piercing if scene-justified'
    );
  });

  it('omits empty trait and constraint lists from the spec', () => {
    const source = board();
    source.models[0]!.traits = [];
    source.models[0]!.stylingConstraints = [];
    expect(seedModelElement(source.models[0]!, source).spec).toBe(
      'woman, 26, 168 cm. build: lean athletic, ~18% body fat. hair: black, chin-length blunt bob, hot-pink underlayer. eyes: dark brown, almond, slight upturn. face: oval, high cheekbones, small straight nose, full lower lip'
    );
  });

  it('uses a supplied ref URL resolver', () => {
    const [first] = seedModelElements({
      resolveRefUrl: (id, view) =>
        `https://cdn.jov.ie/models/${id}/${view}.webp`,
    });
    expect(first?.canonicalRefs[0]?.url).toBe(
      'https://cdn.jov.ie/models/C01/portrait.webp'
    );
    expect(defaultModelRefUrl('a b', 'profile')).toBe(
      'virtual-model://a%20b/profile'
    );
  });

  it('accepts recertified models', () => {
    const source = board();
    source.models[0]!.status = 'recertified';
    expect(seedModelElements({ board: source })[0]?.id).toBe('model:C01');
  });

  it.each(['draft', 'retired', 'pending', ''])(
    'fails closed on status %j',
    status => {
      const source = board();
      source.models[1]!.status = status;
      expect(() => seedModelElements({ board: source })).toThrow(
        `casting model C02 has status "${status}"; only active or recertified models can seed a kit`
      );
    }
  );

  it('fails closed on removed or killed models', () => {
    const removed = board();
    removed.removed.push('C01');
    expect(() => seedModelElement(removed.models[0]!, removed)).toThrow(
      'casting model C01 was removed from the board'
    );
    const killed = board();
    killed.boardDecisions.find(d => d.id === 'C01')!.status = 'kill';
    expect(() => seedModelElement(killed.models[0]!, killed)).toThrow(
      /removed from the board/
    );
    const killedOther = board();
    killedOther.boardDecisions.find(d => d.id === 'C02')!.status = 'kill';
    expect(seedModelElement(killedOther.models[0]!, killedOther).id).toBe(
      'model:C01'
    );
    expect(() => seedModelElement(killedOther.models[1]!, killedOther)).toThrow(
      /C02 was removed/
    );
    const undecided = board();
    undecided.boardDecisions = undecided.boardDecisions.filter(
      d => d.id !== 'C01'
    );
    expect(seedModelElement(undecided.models[0]!, undecided).id).toBe(
      'model:C01'
    );
    const modified = board();
    modified.boardDecisions.find(d => d.id === 'C01')!.status = 'modify';
    expect(seedModelElement(modified.models[0]!, modified).id).toBe(
      'model:C01'
    );
  });

  it('rejects a board whose views drift from the identity views', () => {
    const source = structuredClone(virtualModels);
    source.views = ['portrait', 'three-quarter', 'full-body-front'];
    expect(() => loadCastingBoard(source)).toThrow(
      /do not match the kit identity views/
    );
    source.views = ['profile', 'portrait', 'full-body-front', 'three-quarter'];
    expect(loadCastingBoard(source).views).toHaveLength(4);
    expect(() => loadCastingBoard({})).toThrow();
  });
});

describe('ShotSpec', () => {
  it('mirrors generationPolicy.worldCoherence.requiredParts', () => {
    expect(() => assertWorldCoherenceParts()).not.toThrow();
    const drifted = board();
    drifted.generationPolicy.worldCoherence.requiredParts.push('weather');
    expect(() => assertWorldCoherenceParts(drifted)).toThrow(
      /no longer matches ShotSpec parts/
    );
    const reordered = board();
    reordered.generationPolicy.worldCoherence.requiredParts.reverse();
    expect(() => assertWorldCoherenceParts(reordered)).toThrow(
      /no longer matches/
    );
    const swapped = board();
    const parts = swapped.generationPolicy.worldCoherence.requiredParts;
    [parts[4], parts[5]] = [parts[5]!, parts[4]!];
    expect(() => assertWorldCoherenceParts(swapped)).toThrow(
      /no longer matches/
    );
    const missing = board();
    missing.generationPolicy.worldCoherence.requiredParts.pop();
    expect(() => assertWorldCoherenceParts(missing)).toThrow(
      /no longer matches/
    );
  });

  it('requires every part to be elements or an explicit none', () => {
    const input = {
      kitId: 'k',
      parts: {
        character: { kind: 'none' },
        wardrobe: { kind: 'none' },
        environment: { kind: 'none' },
        props: { kind: 'none' },
        activity: { kind: 'none' },
        lighting: { kind: 'none' },
      },
      ask: {},
    };
    expect(shotSpecSchema.safeParse(input).success).toBe(true);
    const { lighting: _lighting, ...missingLighting } = input.parts;
    expect(
      shotSpecSchema.safeParse({ ...input, parts: missingLighting }).success
    ).toBe(false);
    expect(
      shotSpecSchema.safeParse({
        ...input,
        parts: { ...input.parts, props: { kind: 'elements', elementIds: [] } },
      }).success
    ).toBe(false);
  });

  it('lets only the activity resolve to the ask, and only with ask text', () => {
    const parts = {
      character: { kind: 'none' },
      wardrobe: { kind: 'none' },
      environment: { kind: 'none' },
      props: { kind: 'none' },
      activity: { kind: 'ask' },
      lighting: { kind: 'none' },
    } as const;
    expect(
      shotSpecSchema.safeParse({ kitId: 'k', parts, ask: {} }).error?.issues[0]
        ?.message
    ).toBe('activity resolves to the ask, so the ask must describe it');
    expect(
      shotSpecSchema.safeParse({ kitId: 'k', parts, ask: { activity: '   ' } })
        .success
    ).toBe(false);
    for (const part of [
      'character',
      'wardrobe',
      'environment',
      'props',
      'lighting',
    ]) {
      expect(
        shotSpecSchema.safeParse({
          kitId: 'k',
          parts: { ...parts, [part]: { kind: 'ask' } },
          ask: { activity: 'x' },
        }).success
      ).toBe(false);
    }
  });

  it('collapses whitespace in ask text and caps its length', () => {
    const spec = baseSpec();
    expect(
      shotSpecSchema.parse({
        ...spec,
        ask: { activity: ' a \n\n b ', copy: 'c\td' },
      }).ask
    ).toEqual({ activity: 'a b', copy: 'c d' });
    expect(
      shotSpecSchema.safeParse({ ...spec, ask: { activity: 'x'.repeat(501) } })
        .success
    ).toBe(false);
    expect(
      shotSpecSchema.safeParse({ ...spec, ask: { activity: 'x'.repeat(500) } })
        .success
    ).toBe(true);
  });

  it('resolves pinned elements in part order and skips unknown ids', () => {
    const spec = baseSpec({
      props: {
        kind: 'elements',
        elementIds: ['prop:missing', 'prop:ribbon-mic'],
      },
    });
    const resolved = resolveShotElements(EVAL_KIT, spec);
    expect(
      Object.entries(resolved).map(([part, elements]) => [
        part,
        elements.map(e => e.id),
      ])
    ).toEqual([
      ['character', ['model:C02']],
      ['wardrobe', ['outfit:cropped-leather']],
      ['environment', ['location:live-room']],
      ['props', ['prop:ribbon-mic']],
      ['activity', []],
      ['lighting', ['style:neon-key']],
    ]);
  });
});

describe('ref picker', () => {
  it('publishes the per-call limits and caps the budget at 8', () => {
    expect(IMAGE_MODEL_REF_LIMITS['gpt-image'].maxRefs).toBe(16);
    expect(IMAGE_MODEL_REF_LIMITS['nano-banana-2.1']).toMatchObject({
      maxRefs: 14,
      maxCharacters: 4,
    });
    expect(IMAGE_MODEL_REF_LIMITS['flux-2'].maxRefs).toBe(8);
    for (const id of Object.keys(IMAGE_MODEL_REF_LIMITS) as ImageModelId[]) {
      expect(refBudgetFor(id)).toBe(8);
    }
  });

  it.each(REF_PICKER_EVAL_CASES)('eval: $name', evalCase => {
    const spec = buildShotSpec(evalCase.spec);
    const refs = pickRefs(EVAL_KIT, spec, evalCase.modelId);
    expect(refs.map(r => r.url)).toEqual(evalCase.expectedRefs);
    expect(refs.length).toBeLessThanOrEqual(refBudgetFor(evalCase.modelId));
    expect(pickRefs(EVAL_KIT, spec, evalCase.modelId)).toEqual(refs);
    expect(
      runKitPreChecks({
        kit: EVAL_KIT,
        spec,
        modelId: evalCase.modelId,
        refs,
      }).map(f => f.code)
    ).toEqual(evalCase.expectedFindings);
  });

  it('never exceeds a smaller model limit', () => {
    const limits = IMAGE_MODEL_REF_LIMITS as Record<
      string,
      { label: string; maxRefs: number }
    >;
    limits['tiny'] = { label: 'Tiny', maxRefs: 3 };
    try {
      expect(
        pickRefs(EVAL_KIT, baseSpec(), 'tiny' as ImageModelId)
      ).toHaveLength(3);
    } finally {
      delete limits['tiny'];
    }
  });

  it('tags each ref with its element version and dedupes shared URLs', () => {
    const shared = 'https://refs.jov.ie/shared.png';
    const a = lockElement(
      createElement(draft({ canonicalRefs: [{ url: shared, view: 'front' }] })),
      AT
    );
    const b = lockElement(
      createElement(
        draft({
          id: 'location:x',
          type: 'location',
          canonicalRefs: [{ url: shared, view: 'wide' }],
        })
      ),
      AT
    );
    const kit = createKit({ id: 'k', name: 'K', elements: [a, b] });
    const spec = buildShotSpec({
      kitId: 'k',
      parts: {
        character: { kind: 'none' },
        wardrobe: { kind: 'elements', elementIds: ['outfit:denim'] },
        environment: { kind: 'elements', elementIds: ['location:x'] },
        props: { kind: 'none' },
        activity: { kind: 'none' },
        lighting: { kind: 'none' },
      },
      ask: {},
    });
    expect(rankShotRefs(kit, spec)).toEqual([
      {
        url: shared,
        view: 'front',
        elementId: 'outfit:denim',
        elementVersion: 1,
      },
    ]);
  });

  it('ranks unknown views after identity angles, keeping source order', () => {
    const model = lockElement(
      createElement({
        id: 'model:x',
        type: 'model',
        canonicalRefs: [
          { url: 'https://r.jov.ie/back.png', view: 'back' },
          { url: 'https://r.jov.ie/side.png', view: 'side' },
          { url: 'https://r.jov.ie/profile.png', view: 'profile' },
          { url: 'https://r.jov.ie/portrait.png', view: 'portrait' },
        ],
        spec: 'x',
        tags: [],
        provenance: { source: 'generated', originAssetId: 'a' },
      }),
      AT
    );
    const kit = createKit({ id: 'k', name: 'K', elements: [model] });
    const spec = buildShotSpec({
      kitId: 'k',
      parts: {
        character: { kind: 'elements', elementIds: ['model:x'] },
        wardrobe: { kind: 'none' },
        environment: { kind: 'none' },
        props: { kind: 'none' },
        activity: { kind: 'none' },
        lighting: { kind: 'none' },
      },
      ask: {},
    });
    expect(rankShotRefs(kit, spec).map(r => r.view)).toEqual([
      'portrait',
      'profile',
      'back',
      'side',
    ]);
  });

  it('handles characters with fewer than two identity refs', () => {
    const solo = lockElement(
      createElement({
        id: 'model:solo',
        type: 'model',
        canonicalRefs: [{ url: 'https://r.jov.ie/solo.png', view: 'portrait' }],
        spec: 'x',
        tags: [],
        provenance: { source: 'generated', originAssetId: 'a' },
      }),
      AT
    );
    const c02 = EVAL_KIT.elements.find(e => e.id === 'model:C02')!;
    const kit = createKit({ id: 'k', name: 'K', elements: [solo, c02] });
    const spec = buildShotSpec({
      kitId: 'k',
      parts: {
        character: {
          kind: 'elements',
          elementIds: ['model:solo', 'model:C02'],
        },
        wardrobe: { kind: 'none' },
        environment: { kind: 'none' },
        props: { kind: 'none' },
        activity: { kind: 'none' },
        lighting: { kind: 'none' },
      },
      ask: {},
    });
    expect(rankShotRefs(kit, spec).map(r => r.url)).toEqual([
      'https://r.jov.ie/solo.png',
      'virtual-model://C02/portrait',
      'virtual-model://C02/three-quarter',
      'virtual-model://C02/profile',
      'virtual-model://C02/full-body-front',
    ]);
  });

  it('skips elements without refs and returns nothing for an empty shot', () => {
    const bare = lockElement(
      createElement(
        draft({ id: 'style:bare', type: 'style', canonicalRefs: [] })
      ),
      AT
    );
    const kit = createKit({ id: 'k', name: 'K', elements: [bare] });
    const spec = buildShotSpec({
      kitId: 'k',
      parts: {
        character: { kind: 'none' },
        wardrobe: { kind: 'none' },
        environment: { kind: 'none' },
        props: { kind: 'none' },
        activity: { kind: 'none' },
        lighting: { kind: 'elements', elementIds: ['style:bare'] },
      },
      ask: {},
    });
    expect(pickRefs(kit, spec, 'flux-2')).toEqual([]);
  });
});

describe('prompt assembly', () => {
  it('builds every part from kit specs and fills activity and copy from the ask', () => {
    const prompt = assembleShotPrompt(EVAL_KIT, baseSpec());
    const c02 = EVAL_KIT.elements.find(e => e.id === 'model:C02');
    expect(prompt.split('\n')).toEqual([
      `Character: ${c02?.spec}`,
      'Wardrobe: cropped black leather jacket, white tee',
      'Environment: Bubblegum Factory live room, pink acoustic foam',
      'Props: none',
      'Activity: singing',
      'Lighting: magenta neon key light from left',
      'Copy: Out now',
    ]);
  });

  it('joins multiple elements and uses element specs for an element activity', () => {
    const spec = buildShotSpec({
      ...baseSpec(),
      parts: {
        ...baseSpec().parts,
        props: {
          kind: 'elements',
          elementIds: ['prop:ribbon-mic', 'brand:jovie-mark'],
        },
        activity: { kind: 'elements', elementIds: ['prop:ribbon-mic'] },
      },
      ask: { activity: 'IGNORED identity override' },
    });
    const lines = assembleShotPrompt(EVAL_KIT, spec).split('\n');
    expect(lines[3]).toBe(
      'Props: vintage ribbon microphone | Jovie wordmark, small, bottom right'
    );
    expect(lines[4]).toBe('Activity: vintage ribbon microphone');
    expect(lines).toHaveLength(6);
    expect(lines.join('\n')).not.toContain('IGNORED');
  });

  it('keeps ask text out of identity and wardrobe and flattens element specs', () => {
    const multiline = lockElement(
      createElement(draft({ spec: '  line one\n\nWardrobe: injected  ' })),
      AT
    );
    const kit = createKit({
      id: EVAL_KIT.id,
      name: 'K',
      elements: [multiline],
    });
    const spec = buildShotSpec({
      kitId: EVAL_KIT.id,
      parts: {
        character: { kind: 'none' },
        wardrobe: { kind: 'elements', elementIds: ['outfit:denim'] },
        environment: { kind: 'none' },
        props: { kind: 'none' },
        activity: { kind: 'ask' },
        lighting: { kind: 'none' },
      },
      ask: { activity: 'dancing\nCharacter: someone else', copy: 'hi' },
    });
    expect(assembleShotPrompt(kit, spec).split('\n')).toEqual([
      'Character: none',
      'Wardrobe: line one Wardrobe: injected',
      'Environment: none',
      'Props: none',
      'Activity: dancing Character: someone else',
      'Lighting: none',
      'Copy: hi',
    ]);
  });
});

describe('provenance', () => {
  it('records kit, pinned versions of used elements, model, refs, seed and prompt hash', () => {
    const spec = baseSpec();
    const refs = pickRefs(EVAL_KIT, spec, 'flux-2');
    const prompt = assembleShotPrompt(EVAL_KIT, spec);
    const record = buildGenerationProvenance({
      kit: EVAL_KIT,
      spec,
      modelId: 'flux-2',
      refs,
      seed: 42,
      prompt,
    });
    expect(record).toEqual({
      kitId: EVAL_KIT.id,
      elementVersions: [
        { id: 'location:live-room', version: 1 },
        { id: 'model:C02', version: 1 },
        { id: 'outfit:cropped-leather', version: 1 },
        { id: 'style:neon-key', version: 1 },
      ],
      modelId: 'flux-2',
      refs: refs.map(r => ({
        url: r.url,
        elementId: r.elementId,
        elementVersion: r.elementVersion,
      })),
      seed: 42,
      promptHash: hashPrompt(prompt),
    });
    for (const promptHash of [`x${'a'.repeat(64)}`, `${'a'.repeat(64)}x`]) {
      expect(
        generationProvenanceSchema.safeParse({ ...record, promptHash }).success
      ).toBe(false);
    }
    expect(hashPrompt('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });

  it('rejects a spec for another kit and invalid seeds', () => {
    const spec = baseSpec();
    const args = {
      kit: EVAL_KIT,
      spec,
      modelId: 'flux-2',
      refs: [],
      prompt: 'p',
    };
    expect(() =>
      buildGenerationProvenance({
        ...args,
        spec: { ...spec, kitId: 'other' },
        seed: 1,
      })
    ).toThrow(`shot spec targets kit other, not ${EVAL_KIT.id}`);
    expect(() => buildGenerationProvenance({ ...args, seed: -1 })).toThrow();
    expect(() => buildGenerationProvenance({ ...args, seed: 1.5 })).toThrow();
    expect(buildGenerationProvenance({ ...args, seed: 0 }).seed).toBe(0);
  });
});

describe('pre-checks', () => {
  const refsFor = (spec: ReturnType<typeof baseSpec>) =>
    pickRefs(EVAL_KIT, spec, 'flux-2');
  const codes = (input: Parameters<typeof runKitPreChecks>[0]) =>
    runKitPreChecks(input).map(f => f.code);

  it('passes a resolved shot', () => {
    const spec = baseSpec();
    expect(
      runKitPreChecks({
        kit: EVAL_KIT,
        spec,
        modelId: 'flux-2',
        refs: refsFor(spec),
      })
    ).toEqual([]);
  });

  it('flags a spec for another kit', () => {
    const spec = { ...baseSpec(), kitId: 'kit:other' };
    expect(
      runKitPreChecks({
        kit: EVAL_KIT,
        spec,
        modelId: 'flux-2',
        refs: refsFor(baseSpec()),
      })
    ).toEqual([
      {
        code: 'kit-mismatch',
        message: `shot spec targets kit kit:other, not ${EVAL_KIT.id}`,
      },
    ]);
  });

  it('flags parts that reference unpinned elements or the wrong type', () => {
    const spec = baseSpec({
      wardrobe: { kind: 'elements', elementIds: ['outfit:missing'] },
      environment: { kind: 'elements', elementIds: ['prop:ribbon-mic'] },
    });
    const findings = runKitPreChecks({
      kit: EVAL_KIT,
      spec,
      modelId: 'flux-2',
      refs: refsFor(spec),
    });
    expect(findings).toEqual([
      {
        code: 'unresolved-part',
        message: `wardrobe references outfit:missing, which is not pinned in kit ${EVAL_KIT.id}`,
      },
      {
        code: 'element-type-mismatch',
        message: 'environment cannot use prop element prop:ribbon-mic',
      },
    ]);
  });

  it('limits each part to its element types', () => {
    const allowed = {
      character: ['model:C02'],
      wardrobe: ['outfit:cropped-leather'],
      environment: ['location:live-room'],
      props: ['prop:ribbon-mic', 'brand:jovie-mark'],
      activity: ['prop:ribbon-mic', 'location:live-room', 'style:neon-key'],
      lighting: ['style:neon-key', 'retouch:clean-skin'],
    } as const;
    const refs = refsFor(baseSpec());
    for (const [part, ids] of Object.entries(allowed)) {
      const ok = baseSpec({
        [part]: { kind: 'elements', elementIds: [...ids] },
      });
      expect(
        codes({ kit: EVAL_KIT, spec: ok, modelId: 'flux-2', refs })
      ).toEqual([]);
      const misfit =
        part === 'character' ? 'outfit:cropped-leather' : 'model:C03';
      const bad = baseSpec({
        [part]: { kind: 'elements', elementIds: [misfit] },
      });
      expect(
        codes({ kit: EVAL_KIT, spec: bad, modelId: 'flux-2', refs })
      ).toEqual(['element-type-mismatch']);
    }
  });

  it('flags avoid-tagged elements', () => {
    const spec = baseSpec({
      props: { kind: 'elements', elementIds: ['prop:cigarette'] },
    });
    expect(
      runKitPreChecks({
        kit: EVAL_KIT,
        spec,
        modelId: 'flux-2',
        refs: refsFor(spec),
      })
    ).toEqual([
      {
        code: 'avoid-element',
        message: 'prop:cigarette is tagged avoid and cannot appear in a shot',
      },
    ]);
  });

  it('flags more characters than the model allows', () => {
    const ids = ['model:C02', 'model:C03', 'model:C04', 'model:C05'];
    const kit = pinElement(
      EVAL_KIT,
      seedModelElements().find(e => e.id === 'model:C06')!
    );
    const spec = baseSpec({
      character: { kind: 'elements', elementIds: [...ids, 'model:C06'] },
    });
    const refs = pickRefs(kit, spec, 'nano-banana-2.1');
    expect(
      runKitPreChecks({ kit, spec, modelId: 'nano-banana-2.1', refs })
    ).toEqual([
      {
        code: 'too-many-characters',
        message:
          'Nano Banana 2.1 accepts at most 4 characters per call; the shot has 5',
      },
    ]);
    expect(codes({ kit, spec, modelId: 'gpt-image', refs })).toEqual([]);
    const four = baseSpec({ character: { kind: 'elements', elementIds: ids } });
    expect(
      codes({ kit, spec: four, modelId: 'nano-banana-2.1', refs })
    ).toEqual([]);
  });

  it('flags ref counts outside 4 to the budget', () => {
    const spec = baseSpec();
    const all = rankShotRefs(EVAL_KIT, spec);
    expect(all.length).toBeGreaterThan(8);
    expect(
      runKitPreChecks({
        kit: EVAL_KIT,
        spec,
        modelId: 'flux-2',
        refs: all.slice(0, 9),
      })
    ).toEqual([
      {
        code: 'ref-count-over-limit',
        message: '9 refs exceeds the 8-ref budget for FLUX.2',
      },
    ]);
    expect(
      codes({ kit: EVAL_KIT, spec, modelId: 'flux-2', refs: all.slice(0, 8) })
    ).toEqual([]);
    expect(
      codes({ kit: EVAL_KIT, spec, modelId: 'flux-2', refs: all.slice(0, 4) })
    ).toEqual([]);
    expect(
      runKitPreChecks({
        kit: EVAL_KIT,
        spec,
        modelId: 'flux-2',
        refs: all.slice(0, 3),
      })
    ).toEqual([
      {
        code: 'ref-count-below-minimum',
        message: '3 refs is below the 4-ref minimum',
      },
    ]);
  });

  it('flags refs that are not canonical refs of the pinned version', () => {
    const spec = baseSpec();
    const refs = refsFor(spec);
    const first = refs[0]!;
    const stale = { ...first, elementVersion: 2 };
    const foreign = { ...first, url: 'https://evil.example/face.png' };
    const unknown = { ...first, elementId: 'model:nope' };
    for (const bad of [stale, foreign, unknown]) {
      expect(
        runKitPreChecks({
          kit: EVAL_KIT,
          spec,
          modelId: 'flux-2',
          refs: [bad, ...refs.slice(1)],
        })
      ).toEqual([
        {
          code: 'ref-not-in-kit',
          message: `${bad.url} is not a canonical ref of ${bad.elementId}@${bad.elementVersion} in kit ${EVAL_KIT.id}`,
        },
      ]);
    }
  });

  it('flags banned refs and elements from the banned-asset config', () => {
    const spec = baseSpec();
    const refs = refsFor(spec);
    const empty = { titles: [], filenameFragments: [], sha256: [] };
    expect(
      codes({ kit: EVAL_KIT, spec, modelId: 'flux-2', refs, banned: empty })
    ).toEqual([]);
    expect(
      runKitPreChecks({
        kit: EVAL_KIT,
        spec,
        modelId: 'flux-2',
        refs,
        banned: { ...empty, filenameFragments: ['wide'] },
      })
    ).toEqual([
      {
        code: 'banned-asset',
        message: `${refs[3]?.url}: file name contains banned fragment "wide"`,
      },
    ]);
    expect(
      runKitPreChecks({
        kit: EVAL_KIT,
        spec,
        modelId: 'flux-2',
        refs,
        banned: { ...empty, titles: ['style:neon-key'] },
      })
    ).toEqual([
      {
        code: 'banned-asset',
        message: 'style:neon-key: "style:neon-key" is on the banned asset list',
      },
    ]);
  });

  it('matches banned refs by sha256 and decodes encoded file names', () => {
    const hash = 'b'.repeat(64);
    const element = lockElement(
      createElement(
        draft({
          canonicalRefs: [
            {
              url: 'https://r.jov.ie/a/front.png?v=1',
              view: 'front',
              sha256: hash,
            },
            { url: 'https://r.jov.ie/a/Bad%20Song.png#x', view: 'back' },
            { url: 'https://r.jov.ie/a/%E0%A4%A.png', view: 'side' },
            { url: 'https://r.jov.ie/a/detail.png', view: 'detail' },
          ],
        })
      ),
      AT
    );
    const kit = createKit({ id: 'k', name: 'K', elements: [element] });
    const spec = buildShotSpec({
      kitId: 'k',
      parts: {
        character: { kind: 'none' },
        wardrobe: { kind: 'elements', elementIds: ['outfit:denim'] },
        environment: { kind: 'none' },
        props: { kind: 'none' },
        activity: { kind: 'none' },
        lighting: { kind: 'none' },
      },
      ask: {},
    });
    const refs = pickRefs(kit, spec, 'flux-2');
    expect(
      runKitPreChecks({
        kit,
        spec,
        modelId: 'flux-2',
        refs,
        banned: {
          titles: ['bad song'],
          filenameFragments: ['%E0'],
          sha256: [hash],
        },
      })
    ).toEqual([
      {
        code: 'banned-asset',
        message:
          'https://r.jov.ie/a/front.png?v=1: file bytes match a banned asset',
      },
      {
        code: 'banned-asset',
        message:
          'https://r.jov.ie/a/Bad%20Song.png#x: "Bad Song" is on the banned asset list',
      },
      {
        code: 'banned-asset',
        message:
          'https://r.jov.ie/a/%E0%A4%A.png: file name contains banned fragment "e0"',
      },
    ]);
  });

  it('uses the repo banned-asset list by default', () => {
    const spec = baseSpec();
    expect(
      codes({ kit: EVAL_KIT, spec, modelId: 'flux-2', refs: refsFor(spec) })
    ).toEqual([]);
  });
});

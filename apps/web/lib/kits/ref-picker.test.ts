import { describe, expect, it } from 'vitest';
import { AT, baseSpec, draft } from './__fixtures__/kit-test-helpers';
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
import { buildShotSpec } from './shot-spec';
import { createElement, createKit, lockElement } from './versioning';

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

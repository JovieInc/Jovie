import { describe, expect, it } from 'vitest';
import virtualModels from '../../../../canon/virtual-models.json';
import { baseSpec, board } from './__fixtures__/kit-test-helpers';
import { EVAL_KIT } from './__fixtures__/ref-picker-evals';
import {
  defaultModelRefUrl,
  loadCastingBoard,
  seedModelElement,
  seedModelElements,
} from './seed';
import {
  assertWorldCoherenceParts,
  resolveShotElements,
  shotSpecSchema,
} from './shot-spec';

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

import { describe, expect, it } from 'vitest';
import { AT, baseSpec, draft } from './__fixtures__/kit-test-helpers';
import { EVAL_KIT } from './__fixtures__/ref-picker-evals';
import { runKitPreChecks } from './checks';
import { pickRefs, rankShotRefs } from './ref-picker';
import { seedModelElements } from './seed';
import { buildShotSpec } from './shot-spec';
import {
  createElement,
  createKit,
  lockElement,
  pinElement,
} from './versioning';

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

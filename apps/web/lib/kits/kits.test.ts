import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findKitDrift, lockKit, pinKit, reviseKitElement } from './lock';
import type { KitElementInput, KitInput, LockedKit } from './schema';
import { draftHouseKit } from './seed';
import { planKitShot, SHOT_CONTRACT } from './shot';

const canon = JSON.parse(
  readFileSync(
    path.resolve(__dirname, '../../../../canon/virtual-models.json'),
    'utf8'
  )
);

const sha = (n: number) => n.toString(16).padStart(64, '0');
const ref = (n: number, view?: string) => ({
  sha256: sha(n),
  url: `https://blob.example/refs/${n}.png`,
  ...(view ? { view } : {}),
});

function element(
  id: string,
  kind: KitElementInput['kind'],
  refs: number[],
  overrides: Partial<KitElementInput> = {}
): KitElementInput {
  return {
    id,
    kind,
    version: 1,
    name: id,
    spec: `${id} spec`,
    refs: refs.map(n => ref(n)),
    campaignEligible: true,
    source: null,
    ...overrides,
  };
}

function fixtureKit(): KitInput {
  return {
    id: 'test-kit',
    ownerId: 'org_1',
    version: 1,
    name: 'Test kit',
    elements: [
      element('model-c02', 'model', [], {
        refs: [
          ref(1, 'portrait'),
          ref(2, 'three-quarter'),
          ref(3, 'profile'),
          ref(4, 'full-body-front'),
        ],
      }),
      element('model-c01', 'model', [5], { campaignEligible: false }),
      element('outfit-noir', 'outfit', [10, 11]),
      element('location-live-room', 'location', [20, 21]),
      element('style-35mm', 'style', [30]),
      element('prop-mic', 'prop', [40]),
      element('retouch-white-space', 'retouch', []),
    ],
  };
}

function locked(input: KitInput = fixtureKit()): LockedKit {
  const result = lockKit(input);
  if (!result.ok) throw new Error(result.reason);
  return result.kit;
}

const shot = {
  model: 'model-c02',
  outfit: 'outfit-noir',
  location: 'location-live-room',
  style: 'style-35mm',
  props: ['prop-mic'],
  activity: 'leans into the mic mid-take, eyes closed',
};

describe('kit lock', () => {
  it('freezes elements and refuses visual elements without reference images', () => {
    const kit = locked();
    expect(Object.isFrozen(kit.elements[0])).toBe(true);
    const missing = fixtureKit();
    missing.elements[2] = element('outfit-noir', 'outfit', []);
    expect(lockKit(missing)).toMatchObject({
      ok: false,
      reason: 'missing-refs',
      elementId: 'outfit-noir',
    });
  });

  it('rejects duplicate elements and duplicate refs', () => {
    const dupe = fixtureKit();
    dupe.elements.push(element('prop-mic', 'prop', [41]));
    expect(lockKit(dupe)).toMatchObject({
      ok: false,
      reason: 'duplicate-element',
    });
    const dupeRef = fixtureKit();
    dupeRef.elements[2] = element('outfit-noir', 'outfit', [10, 10]);
    expect(lockKit(dupeRef)).toMatchObject({
      ok: false,
      reason: 'duplicate-ref',
    });
  });

  it('revises one element into the next kit version and keeps the old pin valid only for the old kit', () => {
    const v1 = locked();
    const v2 = reviseKitElement(v1, {
      ...element('outfit-noir', 'outfit', [12]),
      version: 2,
    });
    expect(v2.ok).toBe(true);
    if (!v2.ok) return;
    expect(v2.kit.version).toBe(2);
    expect(v2.kit.digest).not.toBe(v1.digest);
    expect(findKitDrift(v1, pinKit(v1))).toEqual([]);
    expect(findKitDrift(v2.kit, pinKit(v1)).length).toBeGreaterThan(0);
    expect(
      reviseKitElement(v1, {
        ...element('outfit-noir', 'outfit', [12]),
        version: 3,
      })
    ).toMatchObject({ reason: 'version-skip' });
    expect(
      reviseKitElement(v1, {
        ...element('outfit-noir', 'prop', [12]),
        version: 2,
      })
    ).toMatchObject({ reason: 'kind-change' });
  });

  it('detects an element changed after lock', () => {
    const kit = locked();
    const pin = pinKit(kit);
    const tampered = {
      ...kit,
      elements: kit.elements.map(e =>
        e.id === 'outfit-noir' ? { ...e, spec: 'swapped' } : e
      ),
    };
    expect(findKitDrift(tampered, pin)).toContain(
      'element outfit-noir changed after lock'
    );
  });
});

describe('planKitShot', () => {
  it('picks one ref per element first, fills with identity views, and records provenance', () => {
    const kit = locked();
    const plan = planKitShot({
      kit,
      pin: pinKit(kit),
      imageModelId: 'bfl/flux-3.1-image',
      shot,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.refs.map(r => r.sha256)).toEqual(
      [1, 10, 20, 30, 40, 2, 3, 4].map(sha)
    );
    expect(plan.provenance.kit).toEqual(pinKit(kit));
    expect(plan.provenance.digest).toMatch(/^[0-9a-f]{64}$/);
    const again = planKitShot({
      kit,
      pin: pinKit(kit),
      imageModelId: 'bfl/flux-3.1-image',
      shot,
    });
    expect(again.ok && again.provenance.digest).toBe(plan.provenance.digest);
  });

  it('refuses banned, unlisted, and unpinned image models', () => {
    const kit = locked();
    for (const imageModelId of [
      'openai/gpt-image-1.5',
      'unknown/model',
      'recraft/recraft-v3',
    ]) {
      const plan = planKitShot({ kit, pin: pinKit(kit), imageModelId, shot });
      expect(plan.ok).toBe(false);
      expect(!plan.ok && plan.violations.map(v => v.rule)).toContain(
        'image-model'
      );
    }
  });

  it('refuses ineligible models, wrong kinds, unknown elements and activity that restates the kit', () => {
    const kit = locked();
    const plan = planKitShot({
      kit,
      pin: pinKit(kit),
      imageModelId: 'bfl/flux-3.1-image',
      shot: {
        ...shot,
        model: 'model-c01',
        outfit: 'prop-mic',
        location: 'location-missing',
        activity: 'wearing a red dress on a beach',
      },
    });
    expect(!plan.ok && plan.violations.map(v => v.rule).sort()).toEqual(
      [
        'activity-overrides-kit',
        'insufficient-refs',
        'not-campaign-eligible',
        'unknown-element',
        'wrong-kind',
      ].sort()
    );
  });

  it('refuses free text with no kit pins and a drifted kit', () => {
    const kit = locked();
    const freeText = planKitShot({
      kit,
      pin: pinKit(kit),
      imageModelId: 'bfl/flux-3.1-image',
      shot: { activity: 'a woman singing' },
    });
    expect(
      !freeText.ok && freeText.violations.every(v => v.rule === 'invalid-shot')
    ).toBe(true);
    const drifted = planKitShot({
      kit,
      pin: { ...pinKit(kit), version: 9 },
      imageModelId: 'bfl/flux-3.1-image',
      shot,
    });
    expect(!drifted.ok && drifted.violations.map(v => v.rule)).toContain(
      'kit-drift'
    );
  });
});

describe('house kit seed', () => {
  it('maps every canon world-coherence part to the shot contract', () => {
    expect(Object.keys(SHOT_CONTRACT).sort()).toEqual(
      [...canon.generationPolicy.worldCoherence.requiredParts].sort()
    );
  });

  it('drafts canon passports as model elements, clearing only eligible board decisions', () => {
    const kit = draftHouseKit(canon, 'org_jovie');
    const models = kit.elements.filter(e => e.kind === 'model');
    expect(models.map(m => m.name)).toEqual(
      canon.models
        .map((m: { id: string }) => m.id)
        .filter((id: string) => !canon.removed.includes(id))
    );
    const eligible = canon.boardDecisions
      .filter(
        (d: { campaignEligibility: string }) =>
          d.campaignEligibility === 'eligible'
      )
      .map((d: { id: string }) => d.id);
    expect(
      models
        .filter(m => m.campaignEligible)
        .map(m => m.name)
        .sort()
    ).toEqual(
      models
        .map(m => m.name)
        .filter(id => eligible.includes(id))
        .sort()
    );
    expect(kit.elements.some(e => e.kind === 'retouch')).toBe(true);
  });

  it('cannot lock until canon passports carry reference images', () => {
    expect(lockKit(draftHouseKit(canon, 'org_jovie'))).toMatchObject({
      ok: false,
      reason: 'missing-refs',
    });
  });
});

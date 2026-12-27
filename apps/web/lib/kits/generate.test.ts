import sharp from 'sharp';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const generateImageMock = vi.fn();
const generateObjectMock = vi.fn();
vi.mock('ai', () => ({
  generateImage: (args: unknown) => generateImageMock(args),
}));
vi.mock('@/lib/ai/sdk', () => {
  const gateway = Object.assign((id: string) => ({ __model: id }), {
    image: (id: string) => ({ __image: id }),
  });
  return {
    gateway,
    generateObject: (args: unknown) => generateObjectMock(args),
  };
});

import { KIT_SHOT_MODEL_PINS } from '@/lib/constants/ai-models';
import {
  generateKitShot,
  KIT_SHOT_MAX_ATTEMPTS,
  type KitShotDeps,
  type KitShotFailureRecord,
  type KitShotImageProvenance,
} from './generate';
import {
  gatewayKitJudgeOnce,
  type KitVerdict,
  violationsFromKitVerdict,
} from './kit-check';
import { lockKit, pinKit } from './lock';
import { gatewayKitImageGenerator } from './runtime';
import type { KitElementInput, LockedKit } from './schema';

const sha = (n: number) => n.toString(16).padStart(64, '0');
const ref = (n: number) => ({
  sha256: sha(n),
  url: `https://blob.example/refs/${n}.png`,
});

function element(
  id: string,
  kind: KitElementInput['kind'],
  refs: number[]
): KitElementInput {
  return {
    id,
    kind,
    version: 1,
    name: id,
    spec: `${kind} spec for ${id}`,
    refs: refs.map(ref),
    campaignEligible: true,
    source:
      kind === 'retouch' ? { canon: 'retouching', key: 'white-space' } : null,
  };
}

function testKit(): LockedKit {
  const locked = lockKit({
    id: 'test-kit',
    ownerId: 'owner-1',
    version: 1,
    name: 'Test kit',
    elements: [
      element('model-c02', 'model', [1, 2, 3]),
      element('outfit-denim', 'outfit', [10]),
      element('location-loft', 'location', [20]),
      element('style-soft-light', 'style', [30]),
      element('prop-guitar', 'prop', [40]),
      element('retouch-white-space', 'retouch', []),
    ],
  });
  if (!locked.ok) throw new Error(`fixture kit did not lock: ${locked.reason}`);
  return locked.kit;
}

const shot = {
  model: 'model-c02',
  outfit: 'outfit-denim',
  location: 'location-loft',
  style: 'style-soft-light',
  props: ['prop-guitar'],
  activity: 'tunes a guitar on a stool',
};

const flag = (present: boolean, confidence = 0.9) => ({
  present,
  confidence,
  note: 'test',
});

const passVerdict: KitVerdict = {
  identity: { match: true, confidence: 'confident', note: 'same person' },
  wardrobe: flag(true),
  location: flag(true),
  missingProps: [],
  extraPeople: flag(false),
  productUiScreenshot: flag(false),
  visibleCables: flag(false),
  textInImage: flag(false),
  subjectBox: { x: 0.4, y: 0.2, width: 0.2, height: 0.25 },
};

const driftVerdict: KitVerdict = {
  ...passVerdict,
  identity: { match: false, confidence: 'confident', note: 'different jaw' },
  missingProps: ['prop-guitar'],
};

let image: Buffer;
beforeAll(async () => {
  image = await sharp({
    create: { width: 2000, height: 2000, channels: 3, background: '#334455' },
  })
    .png()
    .toBuffer();
});

function harness(overrides: Partial<KitShotDeps> = {}) {
  const saved: KitShotImageProvenance[] = [];
  const failures: KitShotFailureRecord[] = [];
  const alerts: KitShotFailureRecord[] = [];
  const prompts: string[] = [];
  const deps: KitShotDeps = {
    generateImage: vi.fn(async ({ prompt }) => {
      prompts.push(prompt);
      return image;
    }),
    judge: vi.fn(async () => passVerdict),
    budget: { reserveAttempt: vi.fn(async () => ({ ok: true as const })) },
    store: {
      savePassing: vi.fn(async ({ provenance }) => {
        saved.push(provenance);
        return { url: 'https://blob.example/shot.png' };
      }),
      recordFailure: vi.fn(async record => {
        failures.push(record);
      }),
    },
    alert: vi.fn(async record => {
      alerts.push(record);
    }),
    now: () => new Date('2026-12-19T12:00:00Z'),
    ...overrides,
  };
  return { deps, saved, failures, alerts, prompts };
}

function request(kit = testKit()) {
  return {
    jobId: 'job-1',
    kit,
    pin: pinKit(kit),
    shot,
    format: 'retargeting-hero' as const,
  };
}

describe('generateKitShot', () => {
  it('stores a passing image with provenance and a subject box', async () => {
    const h = harness();
    const outcome = await generateKitShot(request(), h.deps);

    expect(outcome.status).toBe('passed');
    if (outcome.status !== 'passed') return;
    expect(outcome.url).toBe('https://blob.example/shot.png');
    expect(outcome.attempts).toEqual([{ attempt: 1, violations: [] }]);
    expect(outcome.provenance).toMatchObject({
      jobId: 'job-1',
      format: 'retargeting-hero',
      imageModelId: 'meta/muse-image-2.0',
      checkModelId: 'zai/glm-5.3-flash',
      attempt: 1,
      width: 2000,
      height: 2000,
      subjectBox: { x: 0.4, y: 0.2, width: 0.2, height: 0.25 },
      retouch: { elementId: 'retouch-white-space', styleId: 'white-space' },
    });
    expect(outcome.provenance.plan.kit.kitId).toBe('test-kit');
    expect(h.saved).toHaveLength(1);
    expect(h.failures).toHaveLength(0);
    expect(h.prompts[0]).toContain('tunes a guitar on a stool');
    expect(h.prompts[0]).toContain('White Space Retouch Style');
    expect(h.prompts[0]).not.toContain('previous attempt failed');
  });

  it('retries a drifted image with the failure reason and passes', async () => {
    const judge = vi
      .fn()
      .mockResolvedValueOnce(driftVerdict)
      .mockResolvedValueOnce(passVerdict);
    const h = harness({ judge });
    const outcome = await generateKitShot(request(), h.deps);

    expect(outcome.status).toBe('passed');
    if (outcome.status !== 'passed') return;
    expect(outcome.provenance.attempt).toBe(2);
    expect(outcome.attempts[0]?.violations.map(v => v.rule)).toEqual([
      'identity-drift',
      'missing-prop',
    ]);
    expect(h.prompts).toHaveLength(2);
    expect(h.prompts[1]).toContain('The previous attempt failed the kit check');
    expect(h.prompts[1]).toContain('different jaw');
    expect(h.prompts[1]).toContain('prop prop-guitar is not visible');
    expect(h.saved).toHaveLength(1);
  });

  it('records a failure after three failed attempts and never shows output', async () => {
    const h = harness({ judge: vi.fn(async () => driftVerdict) });
    const outcome = await generateKitShot(request(), h.deps);

    expect(outcome.status).toBe('failed');
    if (outcome.status !== 'failed') return;
    expect(outcome.failure).toMatchObject({
      reason: 'kit-check-failed',
      countsAgainstCreator: false,
      kitId: 'test-kit',
    });
    expect(outcome.failure.attempts).toHaveLength(KIT_SHOT_MAX_ATTEMPTS);
    expect(h.deps.generateImage).toHaveBeenCalledTimes(KIT_SHOT_MAX_ATTEMPTS);
    expect(h.saved).toHaveLength(0);
    expect(h.failures).toHaveLength(1);
    expect(h.alerts).toHaveLength(0);
  });

  it('hard-stops on the daily cap before any Gateway call and alerts', async () => {
    const h = harness({
      budget: {
        reserveAttempt: vi.fn(async () => ({
          ok: false as const,
          reason: 'creator daily kit shot cap reached',
        })),
      },
    });
    const outcome = await generateKitShot(request(), h.deps);

    expect(outcome.status).toBe('failed');
    if (outcome.status !== 'failed') return;
    expect(outcome.failure.reason).toBe('budget-exhausted');
    expect(outcome.failure.estimatedUsd).toBe(0);
    expect(h.deps.generateImage).not.toHaveBeenCalled();
    expect(h.alerts).toHaveLength(1);
  });

  it('stops mid-job when the daily cap runs out between attempts', async () => {
    const reserveAttempt = vi
      .fn()
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, reason: 'global cap' });
    const h = harness({
      judge: vi.fn(async () => driftVerdict),
      budget: { reserveAttempt },
    });
    const outcome = await generateKitShot(request(), h.deps);

    expect(outcome.status === 'failed' && outcome.failure.reason).toBe(
      'budget-exhausted'
    );
    expect(h.deps.generateImage).toHaveBeenCalledTimes(1);
    const pin = KIT_SHOT_MODEL_PINS['retargeting-hero'];
    expect(
      outcome.status === 'failed' && outcome.failure.estimatedUsd
    ).toBeCloseTo(pin.estimatedUsdPerImage + pin.estimatedUsdPerCheck);
  });

  it('fails closed and alerts when the kit check is unavailable', async () => {
    const h = harness({
      judge: vi.fn(async () => {
        throw new Error('judge timeout');
      }),
    });
    const outcome = await generateKitShot(request(), h.deps);

    expect(outcome.status === 'failed' && outcome.failure.reason).toBe(
      'check-unavailable'
    );
    expect(h.saved).toHaveLength(0);
    expect(h.alerts).toHaveLength(1);
  });

  it('records a Gateway error as a failure with an alert, without retrying', async () => {
    const h = harness({
      generateImage: vi.fn(async () => {
        throw new Error('insufficient credit');
      }),
    });
    const outcome = await generateKitShot(request(), h.deps);

    expect(outcome.status === 'failed' && outcome.failure.reason).toBe(
      'generation-error'
    );
    expect(h.deps.generateImage).toHaveBeenCalledTimes(1);
    expect(h.alerts).toHaveLength(1);
  });

  it('rejects a shot the kit does not cover with no spend', async () => {
    const h = harness();
    const outcome = await generateKitShot(
      { ...request(), shot: { ...shot, outfit: 'outfit-missing' } },
      h.deps
    );

    expect(outcome.status === 'failed' && outcome.failure.reason).toBe(
      'plan-rejected'
    );
    expect(h.deps.budget.reserveAttempt).not.toHaveBeenCalled();
    expect(h.deps.generateImage).not.toHaveBeenCalled();
  });
});

describe('violationsFromKitVerdict', () => {
  const kit = testKit();

  it('passes a clean verdict', () => {
    expect(violationsFromKitVerdict(passVerdict, kit.elements)).toEqual([]);
  });

  it('applies the retouch identity refusal floor before the match flag', () => {
    const rules = violationsFromKitVerdict(
      {
        ...passVerdict,
        identity: { match: true, confidence: 'ambiguous', note: 'blurred' },
      },
      kit.elements
    ).map(v => v.rule);
    expect(rules).toEqual(['identity-refusal']);
  });

  it('blocks low-confidence wardrobe and location matches and banned content', () => {
    const rules = violationsFromKitVerdict(
      {
        ...passVerdict,
        wardrobe: flag(true, 0.3),
        location: flag(false),
        extraPeople: flag(true),
        textInImage: flag(true),
        visibleCables: flag(true, 0.2),
        missingProps: ['not-a-kit-prop'],
      },
      kit.elements
    ).map(v => v.rule);
    expect(rules).toEqual([
      'wardrobe-drift',
      'location-drift',
      'extra-people',
      'text-in-image',
    ]);
  });
});

describe('Gateway adapters (mocked)', () => {
  it('sends the kit refs as reference images to the pinned model', async () => {
    generateImageMock.mockResolvedValueOnce({
      images: [{ uint8Array: new Uint8Array([1, 2, 3]) }],
    });
    const pin = KIT_SHOT_MODEL_PINS['retargeting-hero'];
    const out = await gatewayKitImageGenerator({
      pin,
      prompt: 'p',
      refs: [
        {
          elementId: 'model-c02',
          sha256: sha(1),
          url: 'https://blob.example/1.png',
        },
      ],
    });

    expect(out).toEqual(Buffer.from([1, 2, 3]));
    expect(generateImageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        model: { __image: 'meta/muse-image-2.0' },
        prompt: { text: 'p', images: ['https://blob.example/1.png'] },
        size: '2000x2000',
        maxRetries: 0,
      })
    );
  });

  it('judges on the vision model with the candidate first, then capped refs', async () => {
    generateObjectMock.mockResolvedValueOnce({ object: passVerdict });
    const kit = testKit();
    const refs = [1, 2, 3, 10, 20, 30, 40].map(n => ({
      elementId:
        n < 10
          ? 'model-c02'
          : n === 10
            ? 'outfit-denim'
            : n === 20
              ? 'location-loft'
              : n === 30
                ? 'style-soft-light'
                : 'prop-guitar',
      sha256: sha(n),
      url: `https://blob.example/${n}.png`,
    }));
    const verdict = await gatewayKitJudgeOnce({
      image,
      elements: kit.elements,
      refs,
      pin: KIT_SHOT_MODEL_PINS['retargeting-hero'],
    });

    expect(verdict).toEqual(passVerdict);
    const call = generateObjectMock.mock.calls[0]?.[0];
    expect(call.model).toEqual({ __model: 'zai/glm-5.3-flash' });
    const content = call.messages[0].content;
    expect(content[1]).toMatchObject({
      type: 'image',
      mediaType: 'image/jpeg',
    });
    expect(
      content.slice(2).map((part: { image: URL }) => part.image.href)
    ).toEqual([
      'https://blob.example/1.png',
      'https://blob.example/2.png',
      'https://blob.example/10.png',
      'https://blob.example/20.png',
    ]);
  });
});

import sharp from 'sharp';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const generateObjectMock = vi.fn();
vi.mock('@/lib/ai/sdk', () => ({
  gateway: (id: string) => ({ __model: id }),
  generateObject: (args: unknown) => generateObjectMock(args),
}));

import { KIT_SHOT_MODEL_PINS } from '@/lib/constants/ai-models';
import {
  consensusKitJudge,
  gatewayKitJudge,
  gatewayKitJudgeOnce,
  type KitJudge,
  type KitVerdict,
  violationsFromKitVerdict,
  voteKitVerdicts,
} from './kit-check';
import { lockKit } from './lock';
import type { KitElementInput, LockedKit } from './schema';

const ref = (n: number) => ({
  sha256: n.toString(16).padStart(64, '0'),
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
    source: null,
  };
}

function testKit(): LockedKit {
  const locked = lockKit({
    id: 'test-kit',
    ownerId: 'owner-1',
    version: 1,
    name: 'Test kit',
    elements: [
      element('model-c02', 'model', [1, 2]),
      element('outfit-denim', 'outfit', [10]),
      element('location-loft', 'location', [20]),
      element('prop-guitar', 'prop', [40]),
    ],
  });
  if (!locked.ok) throw new Error(`fixture kit did not lock: ${locked.reason}`);
  return locked.kit;
}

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

let image: Buffer;
beforeAll(async () => {
  image = await sharp({
    create: { width: 64, height: 64, channels: 3, background: '#334455' },
  })
    .png()
    .toBuffer();
});

describe('Gateway kit judge (mocked)', () => {
  it('asks again once when the judge reply fails the schema', async () => {
    generateObjectMock.mockReset();
    const unparsed = Object.assign(new Error('could not parse the response'), {
      name: 'AI_NoObjectGeneratedError',
    });
    generateObjectMock
      .mockRejectedValueOnce(unparsed)
      .mockResolvedValueOnce({ object: passVerdict });
    const kit = testKit();
    const verdict = await gatewayKitJudgeOnce({
      image,
      elements: kit.elements,
      refs: [],
      pin: KIT_SHOT_MODEL_PINS['retargeting-hero'],
    });
    expect(verdict).toEqual(passVerdict);
    expect(generateObjectMock).toHaveBeenCalledTimes(2);

    generateObjectMock
      .mockRejectedValueOnce(unparsed)
      .mockRejectedValueOnce(unparsed);
    await expect(
      gatewayKitJudgeOnce({
        image,
        elements: kit.elements,
        refs: [],
        pin: KIT_SHOT_MODEL_PINS['retargeting-hero'],
      })
    ).rejects.toThrow('could not parse');
  });

  it('runs three judge calls by default', async () => {
    generateObjectMock.mockReset();
    generateObjectMock.mockResolvedValue({ object: passVerdict });
    const kit = testKit();
    await expect(
      gatewayKitJudge({
        image,
        elements: kit.elements,
        refs: [],
        pin: KIT_SHOT_MODEL_PINS['retargeting-hero'],
      })
    ).resolves.toEqual(passVerdict);
    expect(generateObjectMock).toHaveBeenCalledTimes(3);
    generateObjectMock.mockReset();
  });
});

describe('kit judge consensus', () => {
  const judgeInput = () => ({
    image,
    elements: testKit().elements,
    refs: [],
    pin: KIT_SHOT_MODEL_PINS['retargeting-hero'],
  });
  const sequence = (...results: Array<KitVerdict | Error>): KitJudge => {
    let call = 0;
    return async () => {
      const result = results[call++];
      if (!result || result instanceof Error) throw result ?? new Error('none');
      return result;
    };
  };

  it('drops a flag only one judge raises', () => {
    const misread = { ...passVerdict, extraPeople: flag(true) };
    const voted = voteKitVerdicts([misread, passVerdict, passVerdict]);
    expect(violationsFromKitVerdict(voted, testKit().elements)).toEqual([]);
  });

  it('blocks when most judges see the problem', () => {
    const bad: KitVerdict = {
      ...passVerdict,
      identity: { match: false, confidence: 'confident', note: 'jaw' },
      missingProps: ['prop-guitar'],
      extraPeople: flag(true),
    };
    const rules = violationsFromKitVerdict(
      voteKitVerdicts([bad, passVerdict, bad]),
      testKit().elements
    ).map(v => v.rule);
    expect(rules).toEqual(['identity-drift', 'missing-prop', 'extra-people']);
  });

  it('keeps the identity refusal floor when most judges cannot see the face', () => {
    const hidden = {
      ...passVerdict,
      identity: {
        match: true,
        confidence: 'ambiguous' as const,
        note: 'turned',
      },
    };
    const low = {
      ...passVerdict,
      identity: { match: true, confidence: 'low' as const, note: 'small' },
    };
    const rules = violationsFromKitVerdict(
      voteKitVerdicts([passVerdict, hidden, low]),
      testKit().elements
    ).map(v => v.rule);
    expect(rules).toEqual(['identity-refusal']);
    expect(voteKitVerdicts([passVerdict, hidden]).identity.confidence).toBe(
      'ambiguous'
    );
  });

  it('votes on the verdicts it gets and fails closed without a majority', async () => {
    await expect(
      consensusKitJudge(sequence(passVerdict, new Error('down'), passVerdict))(
        judgeInput()
      )
    ).resolves.toEqual(passVerdict);
    await expect(
      consensusKitJudge(
        sequence(passVerdict, new Error('down'), new Error('down'))
      )(judgeInput())
    ).rejects.toThrow('down');
  });
});

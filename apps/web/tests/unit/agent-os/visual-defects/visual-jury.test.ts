import { expect, it } from 'vitest';
import type { DefectFinding } from '@/lib/agent-os/visual-defects/checklist';
import {
  reviewWithVisualJury,
  VISUAL_JURY_MODELS,
} from '@/lib/agent-os/visual-defects/visual-jury';

const disclosure: DefectFinding = {
  category: 'affordance-no-behavior',
  finding: 'Customers expanded with no children',
  severity: 'medium',
  confidence: 0.76,
  bbox: [12, 80, 140, 32],
};

function verdicts(first: DefectFinding[], second: DefectFinding[]) {
  return async ({ model }: { model: string }) =>
    JSON.stringify({
      findings: model === VISUAL_JURY_MODELS[0] ? first : second,
    });
}

it('blocks an empty navigation disclosure when different judges locate the same defect', async () => {
  const second: DefectFinding = {
    ...disclosure,
    finding: 'Empty dropdown in Customers',
    bbox: [20, 82, 85, 31],
  };
  const analyze = verdicts([disclosure], [second]);
  const models: string[] = [];
  const findings = await reviewWithVisualJury(
    'empty-disclosure.png',
    request => {
      models.push(request.model);
      return analyze(request);
    }
  );
  expect(models).toEqual([...VISUAL_JURY_MODELS]);
  expect(new Set(models.map(model => model.split('/')[0])).size).toBe(2);
  expect(findings).toEqual([disclosure]);
});

it('passes clean navigation and does not count two different areas as agreement', async () => {
  await expect(
    reviewWithVisualJury('clean-navigation.png', verdicts([], []))
  ).resolves.toEqual([]);
  await expect(
    reviewWithVisualJury(
      'separate-disclosures.png',
      verdicts(
        [disclosure],
        [
          {
            ...disclosure,
            finding: 'Settings shows an inert disclosure',
            bbox: [100, 240, 85, 31],
          },
        ]
      )
    )
  ).resolves.toEqual([]);
});

it('blocks a single high-severity vote at confidence 0.8 and clears one below it', async () => {
  const high: DefectFinding = {
    ...disclosure,
    severity: 'high',
    confidence: 0.8,
  };
  await expect(
    reviewWithVisualJury('one-vote.png', verdicts([], [high]))
  ).resolves.toEqual([high]);
  await expect(
    reviewWithVisualJury(
      'one-vote.png',
      verdicts([{ ...high, confidence: 0.79 }], [])
    )
  ).resolves.toEqual([]);
});

it('propagates unavailable judges instead of treating partial review as clean', async () => {
  const transport = async ({ model }: { model: string }) =>
    model === VISUAL_JURY_MODELS[0] ? 'bad response' : '{"findings":[]}';
  await expect(
    reviewWithVisualJury('one-unavailable.png', transport)
  ).rejects.toThrow('unparseable review reply');
});

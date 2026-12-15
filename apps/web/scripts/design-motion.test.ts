import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findMotionOpportunities } from './design-motion';
import { runRefPack } from './design-ref-pack';
import { lintCssSource } from './lint-motion-css.mjs';

const root = join(import.meta.dirname, '../../..');
const row = {
  element: 'playlist.track',
  kind: 'item',
  before: false,
  after: true,
  trigger: 'pointer',
  frequency: 'occasional',
  treated: false,
  easyToMiss: true,
};
const panel = { ...row, element: 'settings.inspector', kind: 'panel' };
const count = {
  ...row,
  element: 'audience.total',
  kind: 'value',
  trigger: 'data',
  before: 10,
  after: 11,
};

const screens = {
  calibration: [
    { change: row, expected: 'Item added' },
    { change: panel, expected: 'Panel opened' },
    { change: { ...panel, trigger: 'keyboard' }, expected: null },
    { change: { ...row, trigger: 'hover' }, expected: null },
    { change: { ...row, easyToMiss: false }, expected: null },
    { change: { ...row, kind: 'other' }, expected: null },
  ],
  heldOut: [
    { change: count, expected: 'Value changed from 10 to 11' },
    { change: { ...count, before: 11 }, expected: null },
    { change: { ...count, frequency: 'frequent' }, expected: null },
    { change: { ...panel, treated: true }, expected: null },
    { change: { ...panel, trigger: 'hover' }, expected: null },
  ],
};

describe('earned motion', () => {
  for (const [split, cases] of Object.entries(screens)) {
    it(`beats review-only without decorative proposals on ${split}`, () => {
      const baseline = cases.filter(test => !test.expected).length;
      const correct = cases.filter(({ change, expected }) => {
        const proposals = findMotionOpportunities([change]);
        if (!expected) {
          expect(proposals).toEqual([]);
          return proposals.length === 0;
        }
        expect(proposals).toHaveLength(1);
        const [proposal] = proposals;
        expect(proposal.element).toBe(change.element);
        expect(proposal.duration).toBe('--duration-subtle');
        expect(
          lintCssSource(
            `.target { ${proposal.css} }`,
            'apps/web/components/example.css'
          )
        ).toEqual([]);
        return proposal.reason.includes(expected);
      }).length;
      expect(correct).toBeGreaterThan(baseline);
      expect(correct).toBe(cases.length);
    });
  }

  it('reserves existing treatments before choosing one per element', () => {
    expect(findMotionOpportunities([row, row])).toHaveLength(1);
    expect(findMotionOpportunities([row, { ...row, treated: true }])).toEqual(
      []
    );
  });

  it('freezes the measured references and gives the judge a comparison', () => {
    const dir = mkdtempSync(join(tmpdir(), 'motion-pack-'));
    try {
      const file = join(dir, 'states.json');
      writeFileSync(file, JSON.stringify([row, count]));
      const args = ['--surface', 'homepage', '--route', '/'];
      const plain = JSON.parse(runRefPack([...args, '--json'], root, dir));
      expect(plain.motion.proposals).toEqual([]);
      args.push('--states', file);
      const pack = JSON.parse(runRefPack([...args, '--json'], root, dir));
      expect(pack.packId).not.toBe(plain.packId);
      const prompt = runRefPack([...args, '--prompt'], root, dir);
      expect(prompt).toContain('Value changed from 10 to 11');
      expect(prompt).toContain('Reduced motion');
      for (const proposal of pack.motion.proposals) {
        const ref = pack.motion.references[proposal.reference];
        expect(prompt).toContain(ref.opacityAtQuarters.join('/'));
        expect(readFileSync(join(root, ref.source), 'utf8')).toContain(
          proposal.css
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

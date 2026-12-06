import { describe, expect, it } from 'vitest';
import { STATUS_CHIP } from './StatusBadge';

// Pen: status and lifecycle glyphs use muted semantic color tokens, not bright
// ones. A dot is either a neutral token or a semantic token at <= 75% alpha;
// raw palette classes and solid semantic fills fail.
const MAX_SEMANTIC_ALPHA = 75;
const RAW_PALETTE =
  /(^|\s)(bg|text|border)-(red|green|blue|cyan|amber|yellow|orange|emerald|lime|sky|indigo|violet|purple|pink|rose|teal)-\d{2,3}/;

describe('StatusBadge muted semantic tokens', () => {
  for (const [status, chip] of Object.entries(STATUS_CHIP)) {
    it(`${status} uses only muted token classes`, () => {
      const classes = `${chip.dot} ${chip.dotBorder ?? ''} ${chip.text}`;
      expect(classes).not.toMatch(RAW_PALETTE);
      for (const token of chip.dot.split(/\s+/).filter(Boolean)) {
        const alpha = /^bg-[a-z-]+\/(\d{1,3})$/.exec(token);
        const solidSemantic =
          /^bg-(success|warning|danger|error|accent|accent-blue|accent-green)$/.test(
            token
          );
        expect(solidSemantic).toBe(false);
        if (alpha) {
          expect(Number(alpha[1])).toBeLessThanOrEqual(MAX_SEMANTIC_ALPHA);
        }
      }
    });
  }
});

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  auditMarketingCss,
  checkMarketingCss,
} from './audit-marketing-css.mjs';
import { collectViolations } from './lint-ui-feel.mjs';

const file = 'apps/web/components/site/MarketingFooter.css';

describe('marketing CSS shadow rules', () => {
  it('preserves the source location of literal type and solid footer regressions', () => {
    const css = `.label { font: 600 .6875rem/1.2 sans-serif; }
.marketing-footer-premium .mf-baseband { border-block-start: 1px solid currentColor; }`;
    expect(checkMarketingCss(css, file)).toMatchObject([
      { id: 'ASR-005', file, line: 1 },
      { id: 'ASR-051', file, line: 2 },
    ]);
  });

  it('distinguishes intentional component borders from shared footer seams', () => {
    const css = `.label { font-size: 12px; }
.card { border-top: 1px solid currentColor; }
.mf-baseband {
  --mf-fade-rule: linear-gradient(to right, transparent, currentColor, transparent);
  border-top: 1px solid currentColor;
  border-image: var(--mf-fade-rule) 1;
}`;
    expect(checkMarketingCss(css, file)).toEqual([]);
  });

  it('walks the actual marketing tree without turning existing findings into a gate', () => {
    const { scannedFiles, findings } = auditMarketingCss();
    expect(scannedFiles).toBeGreaterThan(0);
    expect(Array.isArray(findings)).toBe(true);
  });
});

it('allows only the neutral shared footer seam, not a fill or a colored seam', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'ui-feel-footer-seam-'));
  const file = 'components/site/MarketingFooter.css';
  const seam =
    'linear-gradient(to right, transparent, var(--mf-hairline), transparent)';
  try {
    mkdirSync(join(cwd, 'components/site'), { recursive: true });
    writeFileSync(
      join(cwd, file),
      [
        `.marketing-footer-premium { --mf-fade-rule: ${seam}; }`,
        `.marketing-footer-premium { background: ${seam}; }`,
        `.marketing-footer-premium { --mf-fade-rule: ${seam.replace('var(--mf-hairline)', 'red')}; }`,
      ].join('\n')
    );
    expect(await collectViolations({ patterns: [file], cwd })).toEqual([
      { file, line: 2, messageId: 'nonAccentGradient' },
      { file, line: 3, messageId: 'nonAccentGradient' },
    ]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

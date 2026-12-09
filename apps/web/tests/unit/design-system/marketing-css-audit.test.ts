import { describe, expect, it } from 'vitest';
import {
  auditMarketingCss,
  checkMarketingCss,
} from '../../../scripts/audit-marketing-css.mjs';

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

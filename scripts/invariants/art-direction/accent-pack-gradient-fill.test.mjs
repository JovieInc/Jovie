// ci-lane: script-contract-node
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ruleOf } from './accent-pack.mjs';
import { scanSource } from './accent-pack-lib.mjs';

// Accent pack rule (g) for CSS gradients (audit CLR-02, seed s03b). A
// gradient centred on one accent is light only as a glow or an edge; a
// linear or conic one with a full-strength accent stop paints its box.
const OPTS = {
  allowedHex: [
    '#11afff',
    '#8e56f5',
    '#f52bb5',
    '#3ffa8b',
    '#ff7800',
    '#f72a36',
  ],
};
const run = (src, file) => scanSource(src, file, OPTS);

describe('(g) accent gradient fills in CSS (audit CLR-02, seed s03b)', () => {
  const css = (body, selector = '.seeded-mode-card::before') =>
    run(
      `${selector} { ${body} }`,
      'apps/web/components/marketing/MarketingSnapRail.css'
    );
  const fills = ids => ids.filter(id => ruleOf(id) === 'solid-accent-fill');
  it('fails seed s03b: a pseudo-element one-accent gradient fill', () => {
    assert.deepEqual(
      fills(
        css(
          'background: linear-gradient(180deg, var(--color-accent-orange) 0%, transparent 100%)'
        )
      ),
      [
        'solid-accent-fill:apps/web/components/marketing/MarketingSnapRail.css:.seeded-mode-card::before',
      ]
    );
  });
  it('fails conic, repeating and background-image fills and pack hex stops', () => {
    for (const body of [
      'background-image: conic-gradient(from 0deg, var(--noir-ion-ultra), transparent)',
      'background: repeating-linear-gradient(90deg, #ff7800 0 4px, transparent 4px 8px)',
      'background: url(x.png), linear-gradient(var(--color-accent-pink), var(--color-accent-pink))',
    ])
      assert.equal(fills(css(body, '.mode-card')).length, 1, body);
  });
  it('passes glows, edges, faint tints, neutral surfaces and gradient text', () => {
    for (const [body, selector] of [
      [
        'background: radial-gradient(circle at 50% 0%, var(--color-accent-orange), transparent 70%)',
        '.mode-card::after',
      ],
      [
        'background: linear-gradient(90deg, var(--color-accent-blue), transparent)',
        '.mode-card__edge',
      ],
      [
        'height: 1px; background: linear-gradient(90deg, var(--color-accent-blue), transparent)',
        '.mode-card::before',
      ],
      [
        'filter: blur(24px); background: linear-gradient(var(--color-accent-blue), transparent)',
        '.mode-card::before',
      ],
      [
        'background: linear-gradient(180deg, color-mix(in oklab, var(--color-accent-orange) 12%, transparent), transparent)',
        '.mode-card',
      ],
      [
        'background: linear-gradient(180deg, rgb(255 120 0 / 0.1), transparent)',
        '.mode-card',
      ],
      [
        'background: linear-gradient(180deg, var(--noir-ion-canvas) 0%, var(--color-bg-base) 100%)',
        '.homepage-section',
      ],
      [
        'background-image: linear-gradient(135deg, #f0f0f0, #ff7800); background-clip: text',
        '.hero-text',
      ],
      [
        'background: linear-gradient(180deg, #123456, transparent)',
        '.mode-card',
      ],
    ])
      assert.deepEqual(fills(css(body, selector)), [], body);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ruleOf, tightenedIds } from './accent-pack.mjs';
import { expectedAccent, GREEN_RED_MIN_SET } from './accent-pack-config.mjs';
import { scanSource } from './accent-pack-lib.mjs';
import { evaluateRatchet } from './ratchet.mjs';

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
const run = (src, file = 'apps/web/components/Demo.tsx', extra = {}) =>
  scanSource(src, file, { ...OPTS, ...extra });
const rules = ids => ids.map(ruleOf);
const has = (ids, rule) => rules(ids).includes(rule);

describe('threshold constant', () => {
  it('is 6 for both green and red', () => assert.equal(GREEN_RED_MIN_SET, 6));
  it('sets of 5 or fewer rotate ion, ultra, pulse, orange and wrap', () => {
    assert.deepEqual(
      [0, 1, 2, 3, 4].map(i => expectedAccent(i, 5)),
      ['ion', 'ultra', 'pulse', 'orange', 'ion']
    );
    assert.equal(expectedAccent(4, 6), 'mint');
    assert.equal(expectedAccent(5, 6), 'red');
  });
});

describe('(a) off-pack color', () => {
  it('flags a Tailwind palette color', () => {
    const ids = run(
      'export const A = () => <div className="text-red-500 border-teal-300" />;'
    );
    assert.ok(
      ids.includes(
        'off-pack-tailwind:apps/web/components/Demo.tsx:text-red-500'
      )
    );
    assert.ok(
      ids.includes(
        'off-pack-tailwind:apps/web/components/Demo.tsx:border-teal-300'
      )
    );
  });
  it('passes neutrals and pack tokens', () => {
    const ids = run(
      'export const A = () => <div className="text-neutral-500 bg-zinc-900 text-primary-token border-subtle" />;'
    );
    assert.deepEqual(ids, []);
  });
  it('flags a raw accent-like literal in style but not a pack hex or a neutral', () => {
    const bad = run(
      `export const A = () => <div style={{ color: '#1db954' }} />;`
    );
    assert.ok(has(bad, 'off-pack-literal'));
    const ok = run(
      `export const A = () => <div style={{ borderColor: '#11afff', color: '#9da2ac' }} />;`
    );
    assert.deepEqual(ok, []);
  });
  it('flags geist variables but not the pack variables', () => {
    assert.ok(
      has(
        run(`const a = 'var(--geist-amber-solid)';`, 'apps/web/lib/x.ts'),
        'off-pack-var'
      )
    );
    assert.deepEqual(
      run(`const a = 'var(--color-accent-blue)';`, 'apps/web/lib/x.ts'),
      []
    );
  });
  it('skips (a) in a token source file', () => {
    const ids = run(
      '.a{color:var(--geist-amber-solid)}',
      'apps/web/styles/design-system.css',
      { tokenSource: true }
    );
    assert.deepEqual(ids, []);
  });
});

describe('(b) two-tone gradient', () => {
  it('fails Tailwind stops from two hues', () => {
    assert.ok(
      has(
        run(
          'const c = "bg-gradient-to-r from-blue-500 to-purple-500";',
          'apps/web/lib/g.ts'
        ),
        'two-tone-gradient'
      )
    );
    assert.ok(
      has(
        run(
          'const c = "bg-gradient-to-r from-[#11afff] to-[#f52bb5]";',
          'apps/web/lib/g.ts'
        ),
        'two-tone-gradient'
      )
    );
  });
  it('fails a CSS gradient that mixes two accents', () => {
    assert.ok(
      has(
        run(
          '.a{background:linear-gradient(90deg,var(--color-accent-blue),var(--color-accent-pink))}',
          'apps/web/styles/a.css'
        ),
        'two-tone-gradient'
      )
    );
  });
  it('passes one hue in several shades and neutral stops', () => {
    const ids = run(
      'const c = "bg-gradient-to-r from-[#11afff] via-[#0b6fa6] to-transparent";',
      'apps/web/lib/g.ts'
    );
    assert.ok(!has(ids, 'two-tone-gradient'));
    const css = run(
      '.a{background:radial-gradient(circle,rgba(17,175,255,.4),#030406)}',
      'apps/web/styles/a.css'
    );
    assert.ok(!has(css, 'two-tone-gradient'));
  });
});

describe('(c) order and adjacency', () => {
  it('passes the fixed order and its prefixes', () => {
    for (const seq of [
      ['ion', 'ultra', 'pulse'],
      ['ion', 'ultra', 'pulse', 'orange'],
      ['ion', 'ultra', 'pulse', 'orange', 'mint', 'red'],
    ])
      assert.deepEqual(
        run(`export const RING = ${JSON.stringify(seq)};`, 'apps/web/lib/r.ts'),
        []
      );
  });
  it('fails a rotation that starts with pulse', () => {
    const ids = run(
      `export const RING = ['pulse', 'ion', 'ultra'];`,
      'apps/web/lib/r.ts'
    );
    assert.ok(has(ids, 'rotation-order'));
  });
  it('fails orange before pulse and adjacent repeats', () => {
    assert.ok(
      has(
        run(
          `export const RING = ['ion', 'orange', 'pulse'];`,
          'apps/web/lib/r.ts'
        ),
        'rotation-order'
      )
    );
    assert.ok(
      has(
        run(
          `export const RING = ['ion', 'ion', 'ultra'];`,
          'apps/web/lib/r.ts'
        ),
        'adjacent-accent'
      )
    );
  });
  it('ignores neutrals at the head and status lookups', () => {
    assert.deepEqual(
      run(
        `export const RING = ['gray', 'blue', 'purple', 'pink'];`,
        'apps/web/lib/r.ts'
      ),
      []
    );
    assert.deepEqual(
      run(
        `export const STATUS_TONES = ['green', 'orange', 'red'];`,
        'apps/web/lib/r.ts'
      ),
      []
    );
  });
});

describe('(d) one accent per item and per section', () => {
  it('passes a spec grid that rotates per item', () => {
    const src = `
const ACCENTS = ['ion', 'ultra', 'pulse', 'orange'];
export function Grid({ items }) {
  return items.map((item, i) => <div key={item.id} data-accent={ACCENTS[i % ACCENTS.length]}>{item.title}</div>);
}`;
    assert.deepEqual(run(src), []);
  });
  it('passes a carousel that rotates per item', () => {
    const src = `
const RING = ['ion', 'ultra', 'pulse'];
export const Carousel = ({ slides }) => (
  <ul>{slides.map((s, i) => <li key={s.id} data-accent={RING[i % 3]} className="border border-subtle">{s.title}</li>)}</ul>
);`;
    assert.deepEqual(run(src), []);
  });
  it('fails one card with two accents', () => {
    const ids = run(
      `export const C = () => <div className="bg-accent-blue/10 border-t-2 bg-accent-pink/10" />;`
    );
    assert.ok(has(ids, 'multi-accent-item'));
  });
  it('fails hardcoded different accents on sibling sections that are not a rotation', () => {
    const ids = run(
      `export const P = () => (<><section className="bg-accent-blue/10" /><section className="bg-accent-pink/10" /></>);`
    );
    assert.ok(has(ids, 'multi-accent-file'));
  });
  it('lets data-viz paths carry several hardcoded series', () => {
    const src = `export const C = () => (<><i className="bg-accent-blue/10" /><i className="bg-accent-pink/10" /></>);`;
    assert.ok(
      !has(
        run(src, 'apps/web/components/charts/SeriesLegend.tsx'),
        'multi-accent-file'
      )
    );
  });
});

describe('(e) green and red minimum set', () => {
  it('fails a 3-item grid that uses mint', () => {
    const src = `export const ITEMS = [{ title: 'a', accent: 'ion' }, { title: 'b', accent: 'ultra' }, { title: 'c', accent: 'mint' }];`;
    assert.ok(has(run(src, 'apps/web/lib/i.ts'), 'mint-red-min-set'));
  });
  it('fails a 4-item and a 5-item rotation that reaches mint', () => {
    assert.ok(
      has(
        run(
          `export const R = ['ion', 'ultra', 'pulse', 'mint'];`,
          'apps/web/lib/i.ts'
        ),
        'mint-red-min-set'
      )
    );
    assert.ok(
      has(
        run(
          `export const R = ['ion', 'ultra', 'pulse', 'orange', 'mint'];`,
          'apps/web/lib/i.ts'
        ),
        'mint-red-min-set'
      )
    );
  });
  it('passes a 5-item rotation that wraps to ion', () => {
    assert.deepEqual(
      run(
        `export const R = ['ion', 'ultra', 'pulse', 'orange', 'ion'];`,
        'apps/web/lib/i.ts'
      ),
      []
    );
  });
  it('passes a 6-item chart that reaches red', () => {
    const src = `export const SERIES = [
  { id: 'a', accent: 'ion' }, { id: 'b', accent: 'ultra' }, { id: 'c', accent: 'pulse' },
  { id: 'd', accent: 'orange' }, { id: 'e', accent: 'mint' }, { id: 'f', accent: 'red' }];`;
    assert.deepEqual(run(src, 'apps/web/components/charts/series.ts'), []);
  });
  it('requires a dynamic helper to name the threshold', () => {
    const bad = `export function getRotationAccent(i) { return ['ion','ultra','pulse','orange','mint','red'][i % 6]; }`;
    assert.ok(
      has(run(bad, 'apps/web/lib/h.ts'), 'rotation-helper-no-threshold')
    );
    const good = `import { GREEN_RED_MIN_SET } from './c';
export function getRotationAccent(i, size) { const pool = size >= GREEN_RED_MIN_SET ? ['ion','ultra','pulse','orange','mint','red'] : ['ion','ultra','pulse','orange']; return pool[i % pool.length]; }`;
    assert.deepEqual(run(good, 'apps/web/lib/h.ts'), []);
  });
  it('flags an unguarded dynamic palette that contains mint', () => {
    const src = `const PALETTE = ['ion','ultra','pulse','orange','mint','red'];
export const pick = i => PALETTE[i % PALETTE.length];`;
    assert.ok(has(run(src, 'apps/web/lib/p.ts'), 'mint-red-unguarded'));
  });
  it('exempts status components by variant, not by path', () => {
    const src = `export const B = ({ status }) => <span data-status={status} className="bg-accent-green/10" />;`;
    assert.ok(
      !has(run(src, 'apps/web/components/Thing.tsx'), 'mint-red-min-set')
    );
    const decor = `export const B = () => <div className="bg-accent-green/10" />;`;
    assert.ok(
      has(run(decor, 'apps/web/components/Thing.tsx'), 'mint-red-min-set')
    );
  });
});

describe('(f) equal weight', () => {
  it('fails mixed soft and solid fills across peers', () => {
    const src = `export const PEER_FILLS = ['bg-accent-blue/10', 'bg-accent-purple', 'bg-accent-pink/10'];`;
    assert.ok(has(run(src, 'apps/web/lib/w.ts'), 'unequal-weight'));
  });
  it('fails mixed opacities and passes one step', () => {
    assert.ok(
      has(
        run(
          `export const PEER_FILLS = ['bg-accent-blue/10', 'bg-accent-purple/20', 'bg-accent-pink/10'];`,
          'apps/web/lib/w.ts'
        ),
        'unequal-weight'
      )
    );
    assert.ok(
      !has(
        run(
          `export const PEER_FILLS = ['bg-accent-blue/10', 'bg-accent-purple/10', 'bg-accent-pink/10'];`,
          'apps/web/lib/w.ts'
        ),
        'unequal-weight'
      )
    );
  });
});

describe('(g) solid fills on containers', () => {
  it('fails a full-strength accent fill on a card, section or button', () => {
    for (const tag of ['div', 'section', 'button'])
      assert.ok(
        has(
          run(
            `export const A = () => <${tag} className="bg-accent-blue p-4" />;`
          ),
          'solid-accent-fill'
        ),
        tag
      );
    assert.ok(
      has(
        run(
          `export const A = () => <div style={{ background: '#8e56f5' }} />;`
        ),
        'solid-accent-fill'
      )
    );
  });
  it('passes soft tints, strokes, rings, glows and small dots', () => {
    const src = `export const A = () => (<div className="bg-accent-blue/10 border border-accent-blue ring-1 ring-accent-blue shadow-accent-blue"><span className="size-2 rounded-full bg-accent-pink" /></div>);`;
    assert.ok(!has(run(src), 'solid-accent-fill'));
  });
  it('passes a status badge and chart marks', () => {
    assert.ok(
      !has(
        run(
          `export const A = ({ status }) => <div data-status={status} className="bg-accent-green" />;`
        ),
        'solid-accent-fill'
      )
    );
    assert.ok(
      !has(
        run(
          `export const A = () => <div className="bg-accent-blue h-3" />;`,
          'apps/web/components/charts/Bar.tsx'
        ),
        'solid-accent-fill'
      )
    );
  });
});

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

describe('ratchet', () => {
  it('fails on growth and on a stale baseline', () => {
    assert.ok(
      evaluateRatchet({ current: ['a', 'b'], recorded: ['a'], ancestor: null })
        .length > 0
    );
    assert.ok(
      evaluateRatchet({ current: ['a'], recorded: ['a', 'b'], ancestor: null })
        .length > 0
    );
    assert.deepEqual(
      evaluateRatchet({
        current: ['a'],
        recorded: ['a'],
        ancestor: ['a', 'b'],
      }),
      []
    );
  });
});

describe('combine safety', () => {
  it('tighten only drops resolved ids and never adds a live one', () => {
    assert.deepEqual(tightenedIds(['a', 'b', 'c'], ['a', 'c', 'd']), [
      'a',
      'c',
    ]);
    assert.deepEqual(tightenedIds([], ['a']), []);
  });
  it('a shrink passes when only live recorded ids are compared', () => {
    const current = ['a'];
    const recorded = tightenedIds(['a', 'b'], current);
    assert.deepEqual(
      evaluateRatchet({ current, recorded, ancestor: ['a', 'b'] }),
      []
    );
  });
});

describe('(a) custom-property colours (audit CLR-01)', () => {
  const WAVE = `.scrub-gradient-wave {
  --scrub-wave-0: #a78bfa;
  --scrub-wave-35: #c084fc;
  --scrub-wave-60: #f472b6;
  --scrub-wave-100: #60a5fa;
}`;
  it('flags off-pack hexes hidden behind custom properties', () => {
    const ids = run(WAVE, 'apps/web/components/shell/ScrubGradient.wave.css');
    assert.ok(
      ids.includes(
        'off-pack-literal:apps/web/components/shell/ScrubGradient.wave.css:#a78bfa'
      ),
      ids.join('\n')
    );
    assert.ok(has(ids, 'multi-accent-item'), ids.join('\n'));
  });
  it('passes neutral token references and status tokens', () => {
    const ids = run(
      `.wave { --wave-a: var(--color-text-secondary-token); --x-success: #2f9e44; --x-warning: #ff9800; }`,
      'apps/web/components/shell/Wave.css'
    );
    assert.deepEqual(ids, []);
  });
  it('accepts a pack hex in a custom property', () => {
    const ids = run(
      `.wave { --wave-a: #11afff; }`,
      'apps/web/components/shell/Wave.css'
    );
    assert.deepEqual(ids, []);
  });
});

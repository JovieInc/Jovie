// @vitest-environment node
import sharp from 'sharp';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { RETARGETING_LAYOUTS } from '../layouts';
import { fixtureDataUrl, HERO_FIXTURES } from './__fixtures__/heroes';
import { planRetargetingLayout, type Rect } from './plan';
import {
  type RetargetingPackageResult,
  renderRetargetingPackage,
  validateRetargetingCopy,
} from './render';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/ai/sdk', () => ({ gateway: vi.fn(), generateObject: vi.fn() }));

const COPY = {
  headline: 'Your new single is out. Hear it first.',
  cta: { label: 'Listen now', href: 'https://jov.ie/l/maya-launch' },
} as const;

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function clip(rect: Rect, to: Rect): Rect {
  const x = Math.max(rect.x, to.x);
  const y = Math.max(rect.y, to.y);
  return {
    x,
    y,
    width: Math.min(rect.x + rect.width, to.x + to.width) - x,
    height: Math.min(rect.y + rect.height, to.y + to.height) - y,
  };
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

async function region(png: Buffer, rect: Rect): Promise<Buffer> {
  return sharp(png)
    .extract({
      left: rect.x,
      top: rect.y,
      width: rect.width,
      height: rect.height,
    })
    .removeAlpha()
    .raw()
    .toBuffer();
}

function meanAbsDiff(a: Buffer, b: Buffer): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

describe('retargeting package', () => {
  const results = new Map<string, RetargetingPackageResult>();
  const sources = new Map<string, Buffer>();

  beforeAll(async () => {
    for (const fixture of HERO_FIXTURES) {
      const url = await fixtureDataUrl(fixture);
      sources.set(
        fixture.name,
        Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
      );
      results.set(
        fixture.name,
        await renderRetargetingPackage({
          ...COPY,
          hero: { url, subject: fixture.subject },
        })
      );
    }
  }, 120_000);

  describe.each(HERO_FIXTURES.map(f => [f.name, f] as const))(
    '%s hero',
    (name, fixture) => {
      it('renders all four sizes as lint-clean PNGs', async () => {
        const result = results.get(name);
        expect(result?.ok).toBe(true);
        expect(result?.creatives.map(c => c.layout.key)).toEqual(
          RETARGETING_LAYOUTS.map(l => l.key)
        );
        for (const creative of result?.creatives ?? []) {
          expect(creative.lint.violations).toEqual([]);
          expect(await sharp(creative.png).metadata()).toMatchObject({
            format: 'png',
            width: creative.layout.width,
            height: creative.layout.height,
          });
        }
      });

      it('matches the layout snapshot', () => {
        expect(results.get(name)?.creatives.map(c => c.plan)).toMatchSnapshot();
      });

      it('keeps copy inside the safe zone and off the subject', async () => {
        for (const creative of results.get(name)?.creatives ?? []) {
          const { plan } = creative;
          expect(contains(plan.safe, plan.copy)).toBe(true);
          expect(overlap(plan.hero, plan.backdrop)).toBe(
            plan.mode === 'panel'
              ? 0
              : plan.backdrop.width * plan.backdrop.height
          );
          if (!fixture.subject) {
            expect(plan.subject).toBeNull();
            continue;
          }
          const subject = plan.subject as Rect;
          const visible = clip(subject, plan.hero);
          expect(visible.width * visible.height).toBeGreaterThan(0);
          expect(overlap(visible, plan.copy)).toBe(0);
          expect(overlap(visible, plan.backdrop)).toBe(0);

          // The subject's pixels are the hero's pixels: no text, scrim or panel on top.
          const expected = await sharp(sources.get(name) as Buffer)
            .extract({
              left: plan.crop.x,
              top: plan.crop.y,
              width: plan.crop.width,
              height: plan.crop.height,
            })
            .resize(plan.hero.width, plan.hero.height, { fit: 'fill' })
            .png()
            .toBuffer();
          const inner = clip(
            {
              x: visible.x - plan.hero.x,
              y: visible.y - plan.hero.y,
              width: visible.width,
              height: visible.height,
            },
            { x: 0, y: 0, width: plan.hero.width, height: plan.hero.height }
          );
          const diff = meanAbsDiff(
            await region(creative.png, visible),
            await region(expected, inner)
          );
          expect(diff).toBeLessThan(2);
        }
      });
    }
  );

  it('puts copy in the emptiest band when there is no subject box', () => {
    const bands = results
      .get('no-subject')
      ?.creatives.map(c => [c.layout.key, c.plan.band]);
    expect(bands).toEqual([
      ['square', 'top'],
      ['portrait', 'top'],
      ['story', 'top'],
      ['landscape', 'left'],
    ]);
  });
});

describe('planRetargetingLayout', () => {
  it('moves copy onto a solid panel when no crop clears the subject', () => {
    const plan = planRetargetingLayout({
      layout: RETARGETING_LAYOUTS[0],
      source: { width: 2000, height: 2000 },
      subject: { x: 0.15, y: 0.12, width: 0.7, height: 0.76 },
    });
    expect(plan.mode).toBe('panel');
    expect(overlap(plan.hero, plan.backdrop)).toBe(0);
    expect(contains(plan.backdrop, plan.copy)).toBe(true);
  });

  it('shifts the crop so the subject clears the copy band', () => {
    const plan = planRetargetingLayout({
      layout: RETARGETING_LAYOUTS[0],
      source: { width: 1600, height: 2400 },
      subject: { x: 0.4, y: 0.4, width: 0.2, height: 0.2 },
    });
    expect(plan.mode).toBe('overlay');
    // A subject-centered crop starts at y=400 and puts the subject under either band.
    expect(plan.crop.y).not.toBe(400);
    expect(overlap(plan.subject as Rect, plan.copy)).toBe(0);
  });
});

describe('validateRetargetingCopy', () => {
  it('accepts launch copy and shows the smart link without its scheme', () => {
    expect(validateRetargetingCopy(COPY)).toEqual({
      ctaDisplayUrl: 'jov.ie/l/maya-launch',
    });
  });

  it.each(['The rollout starts Friday', 'Our new drop is here'])(
    'rejects "%s"',
    headline => {
      expect(() => validateRetargetingCopy({ ...COPY, headline })).toThrow(
        /launch-vocabulary/
      );
    }
  );

  it('rejects a CTA that is not an https link', () => {
    expect(() =>
      validateRetargetingCopy({
        ...COPY,
        cta: { label: 'Listen now', href: 'http://jov.ie/l/x' },
      })
    ).toThrow(/https/);
  });
});

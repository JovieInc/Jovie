import sharp from 'sharp';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { RETARGETING_LAYOUTS } from '../layouts';
import {
  ARM_FIXTURE_FACE,
  fixtureDataUrl,
  HERO_FIXTURES,
} from './__fixtures__/heroes';
import {
  MIN_SUBJECT_VISIBLE,
  NoSafeLayoutError,
  planRetargetingLayout,
  type Rect,
  type RetargetingLayoutPlan,
  type SubjectBox,
} from './plan';
import {
  RetargetingPackageError,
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

const [SQUARE, , STORY] = RETARGETING_LAYOUTS;

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function clip(rect: Rect, to: Rect): Rect | null {
  const x = Math.max(rect.x, to.x);
  const y = Math.max(rect.y, to.y);
  const width = Math.min(rect.x + rect.width, to.x + to.width) - x;
  const height = Math.min(rect.y + rect.height, to.y + to.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/** A source-fraction box in canvas pixels under the plan's crop. */
function onCanvas(
  box: SubjectBox,
  plan: RetargetingLayoutPlan,
  source: { width: number; height: number }
): Rect {
  const sx = plan.hero.width / plan.crop.width;
  const sy = plan.hero.height / plan.crop.height;
  return {
    x: plan.hero.x + (box.x * source.width - plan.crop.x) * sx,
    y: plan.hero.y + (box.y * source.height - plan.crop.y) * sy,
    width: box.width * source.width * sx,
    height: box.height * source.height * sy,
  };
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

function integer(rect: Rect): Rect {
  const x = Math.ceil(rect.x);
  const y = Math.ceil(rect.y);
  return {
    x,
    y,
    width: Math.floor(rect.x + rect.width) - x,
    height: Math.floor(rect.y + rect.height) - y,
  };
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
  }, 180_000);

  describe.each(HERO_FIXTURES.map(f => [f.name, f] as const))(
    '%s hero',
    (name, fixture) => {
      it('renders all four sizes as lint-clean PNGs', async () => {
        const result = results.get(name);
        expect(result?.creatives.map(c => c.plan)).toMatchSnapshot();
        expect(result?.ok).toBe(true);
        expect(result?.creatives.map(c => c.layout.key)).toEqual(
          RETARGETING_LAYOUTS.map(l => l.key)
        );
        for (const creative of result?.creatives ?? []) {
          expect(creative.lint.violations).toEqual([]);
          expect(creative.lint.vision).toBe('skipped');
          expect(await sharp(creative.png).metadata()).toMatchObject({
            format: 'png',
            width: creative.layout.width,
            height: creative.layout.height,
          });
        }
      });

      it('keeps copy in the safe zone and every person pixel uncovered', async () => {
        for (const creative of results.get(name)?.creatives ?? []) {
          const { plan } = creative;
          expect(contains(plan.safe, plan.copy)).toBe(true);
          expect(contains(plan.area, plan.hero)).toBe(true);
          if (plan.mode === 'panel') {
            expect(overlap(plan.area, plan.backdrop)).toBe(0);
          }
          if (fixture.subject.kind === 'unknown') {
            expect(plan.mode).toBe('panel');
          }
          if (fixture.subject.kind === 'person') {
            expect(plan.subjectVisible).toBeGreaterThanOrEqual(
              MIN_SUBJECT_VISIBLE
            );
          }
          if (!fixture.personPixels) continue;

          const person = onCanvas(fixture.personPixels, plan, fixture);
          const drawn = clip(person, plan.hero);
          expect(drawn).not.toBeNull();
          const visible = drawn as Rect;
          expect(overlap(visible, plan.copy)).toBe(0);
          expect(overlap(visible, plan.backdrop)).toBe(0);

          // The person's pixels are the hero's pixels: no text, scrim or panel on top.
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
          const inCanvas = integer(visible);
          const diff = meanAbsDiff(
            await region(creative.png, inCanvas),
            await region(expected, {
              ...inCanvas,
              x: inCanvas.x - plan.hero.x,
              y: inCanvas.y - plan.hero.y,
            })
          );
          expect(diff).toBeLessThan(2);
        }
      });
    }
  );

  it('puts copy in the emptiest band of a person-free hero', () => {
    expect(
      results
        .get('no-person')
        ?.creatives.map(c => [c.layout.key, c.plan.mode, c.plan.band])
    ).toEqual([
      ['square', 'overlay', 'top'],
      ['portrait', 'overlay', 'top'],
      ['story', 'overlay', 'top'],
      ['landscape', 'overlay', 'left'],
    ]);
  });
});

describe('planRetargetingLayout', () => {
  it('overlays copy when a crop clears the whole person', () => {
    const plan = planRetargetingLayout({
      layout: SQUARE,
      source: { width: 1600, height: 2400 },
      subject: {
        kind: 'person',
        person: { x: 0.4, y: 0.4, width: 0.2, height: 0.2 },
      },
    });
    expect(plan.mode).toBe('overlay');
    expect(overlap(plan.subject as Rect, plan.backdrop)).toBe(0);
    expect(plan.subjectVisible).toBe(1);
    // A person-centred crop starts at y=400 and puts the person under either band.
    expect(plan.crop.y).not.toBe(400);
  });

  it('fits a tall person whole on the panel instead of cropping them', () => {
    const subject = {
      kind: 'person' as const,
      person: { x: 0.15, y: 0.12, width: 0.7, height: 0.76 },
    };
    const plan = planRetargetingLayout({
      layout: SQUARE,
      source: { width: 2000, height: 2000 },
      subject,
    });
    expect(plan.mode).toBe('panel');
    expect(plan.fit).toBe('contain');
    expect(plan.subjectVisible).toBeGreaterThanOrEqual(MIN_SUBJECT_VISIBLE);
    expect(overlap(plan.area, plan.backdrop)).toBe(0);
    expect(contains(plan.backdrop, plan.copy)).toBe(true);
    // A cover crop of the 616px panel area keeps 616 / (1080 x 0.76), about 75%.
    expect(
      plan.area.height / (SQUARE.height * subject.person.height)
    ).toBeLessThan(MIN_SUBJECT_VISIBLE);
  });

  it('protects an arm a face box would miss', () => {
    const arm = HERO_FIXTURES.find(f => f.name === 'arm-across');
    const personPixels = arm?.personPixels as SubjectBox;
    const faceOnly = planRetargetingLayout({
      layout: STORY,
      source: { width: 2000, height: 2000 },
      subject: { kind: 'person', person: ARM_FIXTURE_FACE },
    });
    const whole = planRetargetingLayout({
      layout: STORY,
      source: { width: 2000, height: 2000 },
      subject: arm?.subject,
    });
    const source = { width: 2000, height: 2000 };
    expect(
      overlap(onCanvas(personPixels, faceOnly, source), faceOnly.backdrop)
    ).toBeGreaterThan(0);
    expect(overlap(onCanvas(personPixels, whole, source), whole.backdrop)).toBe(
      0
    );
  });

  it('keeps copy off a hero whose person coverage is unknown', () => {
    for (const layout of RETARGETING_LAYOUTS) {
      const plan = planRetargetingLayout({
        layout,
        source: { width: 2000, height: 2000 },
      });
      expect(plan.mode).toBe('panel');
      expect(overlap(plan.area, plan.backdrop)).toBe(0);
    }
  });

  it('blocks when no layout keeps the person in frame', () => {
    expect(() =>
      planRetargetingLayout({
        layout: SQUARE,
        source: { width: 2000, height: 2000 },
        subject: {
          kind: 'person',
          person: { x: 1.2, y: 0.2, width: 0.2, height: 0.2 },
        },
      })
    ).toThrow(NoSafeLayoutError);
  });

  it('refuses the package rather than render a blocked size', async () => {
    const [fixture] = HERO_FIXTURES;
    await expect(
      renderRetargetingPackage({
        ...COPY,
        hero: {
          url: await fixtureDataUrl(fixture),
          subject: {
            kind: 'person',
            person: { x: 1.2, y: 0.2, width: 0.2, height: 0.2 },
          },
        },
      })
    ).rejects.toThrow(RetargetingPackageError);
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

  it.each([
    ['http://jov.ie/l/x', /https/],
    ['https://example.com/l/x', /smart link/],
  ])('rejects the CTA %s', (href, error) => {
    expect(() =>
      validateRetargetingCopy({
        ...COPY,
        cta: { label: 'Listen now', href },
      })
    ).toThrow(error);
  });
});

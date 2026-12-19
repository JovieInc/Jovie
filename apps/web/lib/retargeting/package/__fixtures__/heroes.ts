import sharp from 'sharp';
import { DESIGN_TOKENS } from '@/lib/design/generated/design-tokens';
import type { SubjectBox } from '../plan';

export interface HeroFixture {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly subject: SubjectBox | null;
  readonly svg: string;
}

const ION = DESIGN_TOKENS.interactive.accent;
const INK = DESIGN_TOKENS.brand.ink;
const { gray } = DESIGN_TOKENS;

/** A head-and-shoulders silhouette filling `box` (pixel units). */
function figure(box: { x: number; y: number; w: number; h: number }): string {
  const cx = box.x + box.w / 2;
  const headR = box.w * 0.26;
  const headCy = box.y + headR * 1.05;
  return `<circle cx="${cx}" cy="${headCy}" r="${headR}" fill="${gray['7']}"/>
  <path d="M ${box.x} ${box.y + box.h} Q ${box.x} ${headCy + headR * 1.4} ${cx} ${headCy + headR * 1.3} Q ${box.x + box.w} ${headCy + headR * 1.4} ${box.x + box.w} ${box.y + box.h} Z" fill="${gray['8']}"/>`;
}

function withFigure(
  name: string,
  width: number,
  height: number,
  subject: SubjectBox
): HeroFixture {
  const box = {
    x: subject.x * width,
    y: subject.y * height,
    w: subject.width * width,
    h: subject.height * height,
  };
  return {
    name,
    width,
    height,
    subject,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${gray['12']}"/><stop offset="1" stop-color="${INK}"/>
  </linearGradient></defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
  <circle cx="${width * 0.82}" cy="${height * 0.2}" r="${Math.min(width, height) * 0.12}" fill="${ION}" opacity="0.55"/>
  ${figure(box)}
</svg>`,
  };
}

function stripes(x: number, y: number, w: number, h: number): string {
  const step = 24;
  const out: string[] = [];
  for (let i = 0; i * step < w; i += 2) {
    out.push(
      `<rect x="${x + i * step}" y="${y}" width="${step}" height="${h}" fill="${ION}"/>`
    );
  }
  return out.join('');
}

/**
 * Three synthetic heroes: a subject to the left of a wide frame, a subject
 * near the top of a tall frame, and no subject box with busy detail along the
 * bottom and right.
 */
export const HERO_FIXTURES: readonly HeroFixture[] = [
  withFigure('stage-left', 2400, 1600, {
    x: 0.14,
    y: 0.18,
    width: 0.26,
    height: 0.6,
  }),
  withFigure('portrait-top', 1600, 2400, {
    x: 0.34,
    y: 0.08,
    width: 0.32,
    height: 0.3,
  }),
  {
    name: 'no-subject',
    width: 2000,
    height: 2000,
    subject: null,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="2000">
  <rect width="100%" height="100%" fill="${INK}"/>
  ${stripes(0, 1100, 2000, 900)}
  ${stripes(1100, 600, 900, 500)}
</svg>`,
  },
];

export async function fixtureDataUrl(fixture: HeroFixture): Promise<string> {
  const png = await sharp(Buffer.from(fixture.svg)).png().toBuffer();
  return `data:image/png;base64,${png.toString('base64')}`;
}

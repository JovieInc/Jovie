import sharp from 'sharp';
import { DESIGN_TOKENS } from '@/lib/design/generated/design-tokens';
import type { HeroSubject, SubjectBox } from '../plan';

export interface HeroFixture {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly subject: HeroSubject;
  /** Every person pixel, in source fractions, whatever `subject` claims. */
  readonly personPixels: SubjectBox | null;
  readonly svg: string;
}

const ION = DESIGN_TOKENS.interactive.accent;
const INK = DESIGN_TOKENS.brand.ink;
const { gray } = DESIGN_TOKENS;

interface PixelBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function toPixels(box: SubjectBox, width: number, height: number): PixelBox {
  return {
    x: box.x * width,
    y: box.y * height,
    w: box.width * width,
    h: box.height * height,
  };
}

/** Head-and-shoulders silhouette filling `box`; the head is the top 52% of its width. */
function figure(box: PixelBox): string {
  const cx = box.x + box.w / 2;
  const headR = box.w * 0.26;
  const headCy = box.y + headR * 1.05;
  return `<circle cx="${cx}" cy="${headCy}" r="${headR}" fill="${gray['7']}"/>
  <path d="M ${box.x} ${box.y + box.h} Q ${box.x} ${headCy + headR * 1.4} ${cx} ${headCy + headR * 1.3} Q ${box.x + box.w} ${headCy + headR * 1.4} ${box.x + box.w} ${box.y + box.h} Z" fill="${gray['8']}"/>`;
}

/** The face box `figure` draws for a body box (source fractions). */
function faceOf(body: SubjectBox, width: number, height: number): SubjectBox {
  const r = body.width * width * 0.26;
  const cx = (body.x + body.width / 2) * width;
  const cy = body.y * height + r * 1.05;
  return {
    x: (cx - r) / width,
    y: (cy - r) / height,
    width: (2 * r) / width,
    height: (2 * r) / height,
  };
}

function backdrop(width: number, height: number, inner: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${gray['12']}"/><stop offset="1" stop-color="${INK}"/>
  </linearGradient></defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
  <circle cx="${width * 0.82}" cy="${height * 0.2}" r="${Math.min(width, height) * 0.12}" fill="${ION}" opacity="0.55"/>
  ${inner}
</svg>`;
}

function personFixture(
  name: string,
  width: number,
  height: number,
  body: SubjectBox
): HeroFixture {
  return {
    name,
    width,
    height,
    subject: {
      kind: 'person',
      person: body,
      face: faceOf(body, width, height),
    },
    personPixels: body,
    svg: backdrop(width, height, figure(toPixels(body, width, height))),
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

const ARM_BODY: SubjectBox = { x: 0.38, y: 0.06, width: 0.24, height: 0.34 };
/** A raised arm reaching from the shoulder down into the lower half. */
const ARM: SubjectBox = { x: 0.56, y: 0.3, width: 0.08, height: 0.58 };
const ARM_PERSON: SubjectBox = {
  x: ARM_BODY.x,
  y: ARM_BODY.y,
  width: ARM.x + ARM.width - ARM_BODY.x,
  height: ARM.y + ARM.height - ARM_BODY.y,
};

const UNKNOWN_BODY: SubjectBox = { x: 0.3, y: 0.2, width: 0.4, height: 0.7 };

/**
 * Synthetic heroes covering the person contract: a subject left of a wide
 * frame, a subject near the top of a tall frame, a face that clears the copy
 * band while an arm crosses it, a person with unknown coverage, and a
 * confidently person-free frame with busy detail along the bottom and right.
 */
export const HERO_FIXTURES: readonly HeroFixture[] = [
  personFixture('stage-left', 2400, 1600, {
    x: 0.14,
    y: 0.18,
    width: 0.26,
    height: 0.6,
  }),
  personFixture('portrait-top', 1600, 2400, {
    x: 0.34,
    y: 0.08,
    width: 0.32,
    height: 0.3,
  }),
  {
    name: 'arm-across',
    width: 2000,
    height: 2000,
    subject: {
      kind: 'person',
      person: ARM_PERSON,
      face: faceOf(ARM_BODY, 2000, 2000),
    },
    personPixels: ARM_PERSON,
    svg: backdrop(
      2000,
      2000,
      `${figure(toPixels(ARM_BODY, 2000, 2000))}<rect x="${ARM.x * 2000}" y="${ARM.y * 2000}" width="${ARM.width * 2000}" height="${ARM.height * 2000}" rx="${ARM.width * 1000}" fill="${gray['8']}"/>`
    ),
  },
  {
    name: 'person-unknown',
    width: 2000,
    height: 2000,
    subject: { kind: 'unknown' },
    personPixels: UNKNOWN_BODY,
    svg: backdrop(2000, 2000, figure(toPixels(UNKNOWN_BODY, 2000, 2000))),
  },
  {
    name: 'no-person',
    width: 2000,
    height: 2000,
    subject: { kind: 'none' },
    personPixels: null,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="2000">
  <rect width="100%" height="100%" fill="${INK}"/>
  ${stripes(0, 1100, 2000, 900)}
  ${stripes(1100, 600, 900, 500)}
</svg>`,
  },
];

/** What a face-only detector reports for the arm fixture. */
export const ARM_FIXTURE_FACE = faceOf(ARM_BODY, 2000, 2000);

export async function fixtureDataUrl(fixture: HeroFixture): Promise<string> {
  const png = await sharp(Buffer.from(fixture.svg)).png().toBuffer();
  return `data:image/png;base64,${png.toString('base64')}`;
}

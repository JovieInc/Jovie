import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  type Capture,
  changedShare,
  type Defect,
  differenceMap,
  differentParts,
  isApproved,
  isBlank,
  judge,
  newDefects,
  verdictMessage,
} from '../../e2e/utils/picture-check';

const WIDTH = 320;
const HEIGHT = 320;

interface Block {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly colour: string;
}

function screen(...blocks: Block[]): Promise<Buffer> {
  return sharp({
    create: {
      width: WIDTH,
      height: HEIGHT,
      channels: 3,
      background: '#050507',
    },
  })
    .composite(
      blocks.map(({ left, top, width, height, colour }) => ({
        input: {
          create: { width, height, channels: 3 as const, background: colour },
        },
        left,
        top,
      }))
    )
    .png()
    .toBuffer();
}

const headline: Block = {
  left: 32,
  top: 64,
  width: 192,
  height: 32,
  colour: '#ffffff',
};
const capture = (
  shot: Buffer,
  defects: readonly Defect[] = [],
  second = shot
): Capture => ({ defects, shots: [shot, second] });

describe('homepage picture check', () => {
  it('passes the same page and a small edit', async () => {
    const main = capture(await screen(headline));
    const edit = capture(await screen({ ...headline, width: 224 }));
    expect(await judge(main, main, false)).toEqual({
      kind: 'pass',
      changed: 0,
    });
    const verdict = await judge(main, edit, false);
    expect(verdict.kind).toBe('pass');
    expect(verdict.changed).toBeCloseTo(0.01, 5);
  });

  it('passes an approved new design and asks for approval when there is none', async () => {
    const main = capture(await screen(headline));
    const redesign = capture(
      await screen({ left: 0, top: 0, width: 320, height: 160, colour: '#36f' })
    );
    expect((await judge(main, redesign, true)).kind).toBe('pass');
    expect((await judge(main, redesign, false)).kind).toBe('needs-ok');
  });

  it('fails new breakage even when the design is approved', async () => {
    const shot = await screen(headline);
    const defect: Defect = { kind: 'no-main-action', detail: 'gone' };
    const verdict = await judge(capture(shot), capture(shot, [defect]), true);
    expect(verdict).toEqual({ kind: 'broken', changed: 0, defects: [defect] });
    expect(verdictMessage('375px', verdict)).toBe(
      'PICTURE-BROKEN 375px: no-main-action (gone)'
    );
  });

  it('does not blame a change for a defect main already has', () => {
    const missing = (detail: string): Defect => ({
      kind: 'broken-image',
      detail,
    });
    expect(newDefects([missing('a')], [missing('b')])).toEqual([]);
    expect(newDefects([missing('a')], [missing('a'), missing('b')])).toEqual([
      missing('b'),
    ]);
  });

  it('ignores what moves by itself on main, not what starts moving in the change', async () => {
    const still = await screen(headline);
    const moving = await screen(headline, {
      left: 0,
      top: 160,
      width: 320,
      height: 160,
      colour: '#808080',
    });
    expect(await changedShare([still, moving], [moving, still])).toBe(0);
    expect(await changedShare([still, still], [moving, still])).toBe(0.5);
  });

  it('draws where the page differs', async () => {
    const still = await screen(headline);
    const edit = await screen({ ...headline, width: 224 });
    const map = await differenceMap([still, still], [edit, edit]);
    expect(map.split('\n')).toHaveLength(10);
    expect(map.split('\n')[2]).toBe('.......#..');
    expect(map.match(/#/g)).toHaveLength(1);
    expect(differentParts('.#\n##', ['h1', 'img a', 'img b', 'img a'])).toEqual(
      ['img a', 'img b']
    );
  });

  it('counts a different screen size as fully changed', async () => {
    const shot = await screen(headline);
    const small = await sharp(shot).resize(160, 160).png().toBuffer();
    expect(await changedShare([shot, shot], [small, small])).toBe(1);
  });

  it('knows an empty page from a dark one', async () => {
    expect(await isBlank(await screen())).toBe(true);
    expect(await isBlank(await screen(headline))).toBe(false);
  });

  it('counts an approval only when it is valid and travels with the change', () => {
    const approval = { onMain: 'old', inChange: 'new', problems: [] };
    expect(isApproved(approval)).toBe(true);
    expect(isApproved({ ...approval, inChange: 'old' })).toBe(false);
    expect(isApproved({ ...approval, inChange: null })).toBe(false);
    expect(isApproved({ ...approval, onMain: null })).toBe(true);
    expect(isApproved({ ...approval, problems: ['sources changed'] })).toBe(
      false
    );
  });
});

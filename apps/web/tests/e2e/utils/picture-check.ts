import sharp from 'sharp';

/**
 * Picture check: is the page broken, or does it just look new?
 *
 * The old check compared the homepage with saved pictures, so every new design
 * failed and only a refresh of those pictures could let it through. This one
 * compares the change with what main renders today, in the same browser on the
 * same machine, and answers two separate questions:
 *
 *   broken    The change adds a defect main does not have. Always fails.
 *   needs-ok  Nothing is broken, but the first screen looks clearly different
 *             and no approval travels with the change. A receipt clears it; no
 *             saved picture has to be refreshed.
 *
 * Everything here is pure, so the unit tests can prove each verdict.
 */

export const DEFECTS = [
  'page-error',
  'http-error',
  'blank',
  'no-headline',
  'no-main-action',
  'main-action-blocked',
  'sideways-scroll',
  'broken-image',
  'failed-file',
  'error-copy',
  'still-loading',
] as const;
export type DefectKind = (typeof DEFECTS)[number];

export interface Defect {
  readonly kind: DefectKind;
  readonly detail: string;
}

export interface Capture {
  readonly defects: readonly Defect[];
  /**
   * Two shots of the same build, main's from two separate visits. Where they
   * differ, the page moves by itself.
   */
  readonly shots: readonly [Buffer, Buffer];
  /** What sits in the middle of each tile, for the log. */
  readonly parts?: readonly string[];
}

export type Verdict =
  | { readonly kind: 'pass'; readonly changed: number }
  | {
      readonly kind: 'broken';
      readonly changed: number;
      readonly defects: readonly Defect[];
    }
  | { readonly kind: 'needs-ok'; readonly changed: number };

/** Side of the squares the two pictures are cut into, in pixels. */
export const TILE = 32;
/** A colour channel must move this far (of 255) for a pixel to count. */
const CHANNEL_DELTA = 24;
/** Share of a tile's pixels that must move for the tile to count. */
const TILE_SHARE = 0.03;
/** Share of the first screen that must change before it needs an approval. */
export const NEW_LOOK_SHARE = 0.2;
/** One flat colour over this much of the screen means nothing rendered. */
const BLANK_SHARE = 0.998;

interface Raster {
  readonly width: number;
  readonly height: number;
  readonly data: Buffer;
}

async function raster(png: Buffer): Promise<Raster> {
  const { data, info } = await sharp(png)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

/** Marks every tile where the two pictures differ. */
function changedTiles(left: Raster, right: Raster): boolean[] {
  const columns = Math.ceil(left.width / TILE);
  const rows = Math.ceil(left.height / TILE);
  if (left.width !== right.width || left.height !== right.height)
    return new Array<boolean>(columns * rows).fill(true);
  const moved = new Array<number>(columns * rows).fill(0);
  const seen = new Array<number>(columns * rows).fill(0);
  for (let y = 0; y < left.height; y += 1) {
    for (let x = 0; x < left.width; x += 1) {
      const tile = Math.floor(y / TILE) * columns + Math.floor(x / TILE);
      const at = (y * left.width + x) * 3;
      const delta = Math.max(
        Math.abs((left.data[at] ?? 0) - (right.data[at] ?? 0)),
        Math.abs((left.data[at + 1] ?? 0) - (right.data[at + 1] ?? 0)),
        Math.abs((left.data[at + 2] ?? 0) - (right.data[at + 2] ?? 0))
      );
      seen[tile] = (seen[tile] ?? 0) + 1;
      if (delta > CHANNEL_DELTA) moved[tile] = (moved[tile] ?? 0) + 1;
    }
  }
  return moved.map((count, tile) => count > (seen[tile] ?? 0) * TILE_SHARE);
}

/**
 * Share of the first screen that looks different, from 0 to 1. Tiles that move
 * by themselves on main (a shader, a carousel) say nothing and are left out;
 * a part that only starts moving in the change is a real difference.
 */
export async function changedShare(
  before: Capture['shots'],
  after: Capture['shots']
): Promise<number> {
  const [first, second, next] = await Promise.all([
    raster(before[0]),
    raster(before[1]),
    raster(after[0]),
  ]);
  const restless = changedTiles(first, second);
  const judged = changedTiles(first, next).filter((_, tile) => !restless[tile]);
  return judged.length === 0
    ? 0
    : judged.filter(Boolean).length / judged.length;
}

/**
 * Where the first screen differs, one character per tile: `#` looks different,
 * `~` moves by itself on main, `.` is the same. Printed so an author can see
 * what changed without opening the pictures.
 */
export async function differenceMap(
  before: Capture['shots'],
  after: Capture['shots']
): Promise<string> {
  const [first, second, next] = await Promise.all([
    raster(before[0]),
    raster(before[1]),
    raster(after[0]),
  ]);
  const restless = changedTiles(first, second);
  const marks = changedTiles(first, next).map((changed, tile) =>
    restless[tile] ? '~' : changed ? '#' : '.'
  );
  const columns = Math.ceil(first.width / TILE);
  const lines: string[] = [];
  for (let at = 0; at < marks.length; at += columns)
    lines.push(marks.slice(at, at + columns).join(''));
  return lines.join('\n');
}

/** The parts of the page the map marks as different, most tiles first. */
export function differentParts(map: string, parts: readonly string[] = []) {
  const counts = new Map<string, number>();
  [...map.replaceAll('\n', '')].forEach((mark, tile) => {
    const part = parts[tile];
    if (mark === '#' && part) counts.set(part, (counts.get(part) ?? 0) + 1);
  });
  return [...counts]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 6)
    .map(([part]) => part);
}

/** True when one flat colour covers the whole screen. */
export async function isBlank(png: Buffer): Promise<boolean> {
  const { data } = await raster(png);
  const counts = new Map<number, number>();
  let top = 0;
  for (let at = 0; at < data.length; at += 3) {
    const colour =
      (((data[at] ?? 0) >> 3) << 10) |
      (((data[at + 1] ?? 0) >> 3) << 5) |
      ((data[at + 2] ?? 0) >> 3);
    const count = (counts.get(colour) ?? 0) + 1;
    counts.set(colour, count);
    if (count > top) top = count;
  }
  return top / (data.length / 3) > BLANK_SHARE;
}

/**
 * The defects the change adds. A defect main already has never blocks a
 * change, so the check only ratchets: it stops new breakage and nothing else.
 */
export function newDefects(
  before: readonly Defect[],
  after: readonly Defect[]
): Defect[] {
  const known = new Map<DefectKind, number>();
  for (const { kind } of before) known.set(kind, (known.get(kind) ?? 0) + 1);
  return after.filter(({ kind }) => {
    const left = known.get(kind) ?? 0;
    if (left > 0) known.set(kind, left - 1);
    return left === 0;
  });
}

export async function judge(
  before: Capture,
  after: Capture,
  approved: boolean
): Promise<Verdict> {
  const changed = await changedShare(before.shots, after.shots);
  const defects = newDefects(before.defects, after.defects);
  if (defects.length > 0) return { kind: 'broken', changed, defects };
  if (changed > NEW_LOOK_SHARE && !approved)
    return { kind: 'needs-ok', changed };
  return { kind: 'pass', changed };
}

export interface ApprovalInput {
  /** Receipt text on main, or null when main has none. */
  readonly onMain: string | null;
  /** Receipt text in the change, or null when it has none. */
  readonly inChange: string | null;
  /** What is wrong with the change's receipt; empty when it is valid. */
  readonly problems: readonly string[];
}

/**
 * An approval counts only when it travels with the change. The receipt main
 * already holds approved an earlier design, so it approves nothing new.
 */
export function isApproved({ onMain, inChange, problems }: ApprovalInput) {
  return inChange !== null && inChange !== onMain && problems.length === 0;
}

const percent = (share: number) => `${Math.round(share * 100)}%`;

/** The line a failing test throws; visual-baseline-carry.mjs reads its prefix. */
export function verdictMessage(screen: string, verdict: Verdict): string {
  if (verdict.kind === 'broken')
    return `PICTURE-BROKEN ${screen}: ${verdict.defects
      .map(({ kind, detail }) => `${kind} (${detail})`)
      .join('; ')}`;
  if (verdict.kind === 'needs-ok')
    return `PICTURE-NEEDS-OK ${screen}: ${percent(verdict.changed)} of the first screen looks different, and no approval travels with this change`;
  return `PICTURE-PASS ${screen}: ${percent(verdict.changed)} of the first screen looks different, nothing is broken`;
}

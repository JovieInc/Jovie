/**
 * The reviewer's palette, read from the repo's color source of truth
 * (apps/web/design/ziawi-color-sot.json) and the accent-pack variants the
 * art-direction invariant already allows. Verified-badge marks form a second
 * palette that only verified contexts may use.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EXTRA_PACK_HEX } from '../invariants/art-direction/accent-pack-config.mjs';
import { buildPalette } from './color.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** Palette from the repo's color source of truth (apps/web/design/ziawi-color-sot.json). */
export function loadPalettes(repoRoot = REPO_ROOT) {
  const sot = JSON.parse(
    readFileSync(`${repoRoot}apps/web/design/ziawi-color-sot.json`, 'utf8')
  );
  const marks = [
    ...new Set(
      Object.values(sot.marks?.dark ?? {}).concat(
        Object.values(sot.marks?.light ?? {})
      )
    ),
  ]
    .map(h => h.toLowerCase())
    .filter(h => h !== '#ffffff');
  const extra = EXTRA_PACK_HEX.filter(h => !marks.includes(h.toLowerCase()));
  return {
    palette: buildPalette({ accents: sot.accents.hex, extra }),
    paletteWithMarks: buildPalette({ accents: sot.accents.hex, extra, marks }),
  };
}

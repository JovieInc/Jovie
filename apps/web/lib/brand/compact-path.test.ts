import { describe, expect, it } from 'vitest';
import { compactPath } from './compact-path';
import { wordmarkGeometry } from './tokens';

const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, Z: 0 };

/** Every absolute point an outline names, in either command style. */
function points(path: string): number[][] {
  const out: number[][] = [];
  let x = 0;
  let y = 0;
  let start = [0, 0];
  for (const [, command, args] of path.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const kind = command.toUpperCase();
    const relative = command !== kind;
    const all = (args.match(/-?[\d.]+/g) ?? []).map(Number);
    const arity = ARITY[kind];
    for (let at = 0; at === 0 || at < all.length; at += arity || 1) {
      const n = all.slice(at, at + arity);
      const [dx, dy] = relative ? [x, y] : [0, 0];
      if (kind === 'Z') [x, y] = start;
      else if (kind === 'H') x = n[0] + dx;
      else if (kind === 'V') y = n[0] + dy;
      else {
        for (let i = 0; i < n.length - 2; i += 2) {
          out.push([n[i] + dx, n[i + 1] + dy]);
        }
        [x, y] = [n[n.length - 2] + dx, n[n.length - 1] + dy];
        if (kind === 'M') start = [x, y];
      }
      out.push([x, y]);
    }
  }
  return out;
}

describe('compactPath', () => {
  it.each([16, 24])(
    'keeps every point of the %ipx wordmark in place',
    height => {
      for (const { d } of wordmarkGeometry(height).glyphs) {
        const before = points(d);
        const after = points(compactPath(d));
        expect(after).toHaveLength(before.length);
        before.forEach(([x, y], i) => {
          expect(Math.abs(after[i][0] - x)).toBeLessThan(0.051);
          expect(Math.abs(after[i][1] - y)).toBeLessThan(0.051);
        });
      }
    }
  );

  it('takes at least 30% off the drawn name', () => {
    const { glyphs } = wordmarkGeometry(24);
    const size = (paths: string[]) => paths.join('').length;
    expect(size(glyphs.map(g => compactPath(g.d)))).toBeLessThan(
      size(glyphs.map(g => g.d)) * 0.7
    );
  });
});

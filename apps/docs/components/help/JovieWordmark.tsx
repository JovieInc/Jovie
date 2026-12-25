import { JOVIE_BRAND_GEOMETRY } from '../../../../packages/ui/brand/geometry.gen';

const WORDMARK = JOVIE_BRAND_GEOMETRY.wordmark.text;
const [, , WIDTH, HEIGHT] = WORDMARK.viewBox;

/**
 * The Jovie name, drawn from the shared brand geometry with `currentColor` so
 * it follows the Help Center theme. Its o is the mark, so nothing sits beside it.
 */
export function JovieWordmark({ height = 20 }: { height?: number }) {
  return (
    <svg
      role='img'
      aria-label='Jovie'
      width={(height * WIDTH) / HEIGHT}
      height={height}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      fill='currentColor'
    >
      {WORDMARK.glyphs.map(glyph => (
        <path key={glyph.char} d={glyph.d} />
      ))}
    </svg>
  );
}

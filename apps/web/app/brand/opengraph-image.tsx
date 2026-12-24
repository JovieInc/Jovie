import { ImageResponse } from 'next/og';
import { wordmarkGeometry } from '@/lib/brand';
import { loadDMSansFont } from '@/lib/share/image-utils';

export const runtime = 'nodejs';
export const revalidate = false;
export const alt = 'Jovie Brand';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const WORDMARK_HEIGHT = 180;

export default async function Image() {
  const dmSansFont = await loadDMSansFont();
  const wordmark = wordmarkGeometry(WORDMARK_HEIGHT);

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#08090a',
      }}
    >
      <svg
        width={WORDMARK_HEIGHT * wordmark.aspect}
        height={WORDMARK_HEIGHT}
        viewBox={wordmark.viewBox}
        xmlns='http://www.w3.org/2000/svg'
        aria-hidden='true'
      >
        {wordmark.glyphs.map(glyph => (
          <path key={glyph.char} fill='#F5F4F0' d={glyph.d} />
        ))}
      </svg>
      <div
        style={{
          marginTop: 56,
          fontFamily: 'DM Sans, sans-serif',
          fontSize: 26,
          color: 'rgba(245,244,240,0.6)',
          letterSpacing: 0,
        }}
      >
        One loop. Every release.
      </div>
    </div>,
    {
      ...size,
      fonts: [
        {
          name: 'DM Sans',
          data: dmSansFont,
          weight: 400,
          style: 'normal',
        },
      ],
    }
  );
}

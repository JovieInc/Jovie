import { notFound } from 'next/navigation';
import '../../../styles/system-b-app.css';
import { Suspense } from 'react';
import { HeroShellCapture } from './HeroShellCapture';

/**
 * Dev-only capture route for the homepage hero product visual: the real app
 * shell (sidebar, releases library, open audio player, right rail) on Tim
 * White's full catalog. Hovering a row swaps the right rail; nothing else is
 * interactive and no dev or app chrome renders.
 *
 * Query params: `w` / `h` pin the shell to exactly that many pixels (hero crop
 * is 2.40:1, e.g. `?w=1600&h=667`); rows that do not fully fit are dropped, type
 * is never shrunk. `hover=<releaseSlug>` picks the row whose rail shows.
 */
export default async function HeroShellPage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    readonly w?: string;
    readonly h?: string;
    readonly hover?: string;
  }>;
}) {
  if (process.env.NODE_ENV !== 'development') notFound();

  const { w, h, hover } = await searchParams;
  const size = (value?: string) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 320 ? Math.round(n) : undefined;
  };

  return (
    <Suspense>
      <HeroShellCapture width={size(w)} height={size(h)} hoverSlug={hover} />
    </Suspense>
  );
}

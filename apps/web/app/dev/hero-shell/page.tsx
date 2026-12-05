import { notFound } from 'next/navigation';
import '../../../styles/system-b-app.css';
import { Suspense } from 'react';
import { HeroShellCapture } from './HeroShellCapture';

/**
 * Dev-only capture route for the homepage hero product visual: the real app
 * shell (sidebar, releases library, open audio player, right rail) on Tim
 * White's full catalog. Hovering a row swaps the right rail; nothing else is
 * interactive. Capture at 1440 or 1600 wide; `?w=` pins an explicit width.
 */
export default async function HeroShellPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ readonly w?: string }>;
}) {
  if (process.env.NODE_ENV !== 'development') notFound();

  const { w } = await searchParams;
  const width = Number(w);

  return (
    <Suspense>
      <HeroShellCapture
        width={Number.isFinite(width) && width >= 1024 ? width : undefined}
      />
    </Suspense>
  );
}

// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.test.tsx
// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.certificate.test.tsx
import type { ReactNode } from 'react';
import { HOMEPAGE_ROUND2_HEADLINE_BREAKS } from '@/data/homepageRound2Copy';

/** Approved line breaks for round-2 section headlines (two lines max). */
export function homepageRound2HeadlineLines(text: string): ReactNode {
  const parts = HOMEPAGE_ROUND2_HEADLINE_BREAKS[text];
  if (!parts) {
    return text;
  }
  const [first, second] = parts;
  if (!second) {
    return <span className='homepage-r2__line'>{first}</span>;
  }
  return (
    <>
      <span className='homepage-r2__line'>{first}</span>{' '}
      <span className='homepage-r2__line'>{second}</span>
    </>
  );
}

export function HomepageRound2Headline({
  id,
  text,
}: Readonly<{
  id: string;
  text: string;
}>) {
  return (
    <h2
      id={id}
      className='homepage-r2__headline text-balance'
      data-homepage-section-heading
    >
      {homepageRound2HeadlineLines(text)}
    </h2>
  );
}

import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import '../../../../(home)/home.css';
import { HomepageRound2Sections } from '@/components/homepage/round2/HomepageRound2Sections';
import {
  isRenderFixtureEnabled,
  RENDER_FIXTURE_METADATA,
} from '@/lib/render-fixture-policy';

export const revalidate = false;
export const metadata = RENDER_FIXTURE_METADATA;

export default async function HomepageRound2RenderPage() {
  await connection();
  if (!isRenderFixtureEnabled()) notFound();

  return (
    <div className='home-viewport min-h-svh bg-base text-primary-token'>
      <HomepageRound2Sections />
    </div>
  );
}

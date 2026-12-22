import Link from 'next/link';
import { notFound } from 'next/navigation';
import { RENDERS_COPY } from '@/data/marketing/rendersCopy';
import { HOMEPAGE_PROFILE_SHOWCASE_STATES } from '@/features/home/homepage-profile-preview-fixture';
import { MARKETING_RENDER_ROUTE_SURFACES } from '@/features/home/MarketingRenderSurface';
import {
  isRenderFixtureEnabled,
  RENDER_FIXTURE_METADATA,
} from '@/lib/render-fixture-policy';

export const revalidate = false;
export const metadata = RENDER_FIXTURE_METADATA;

const states = Object.keys(HOMEPAGE_PROFILE_SHOWCASE_STATES);

export default function RendersIndexPage() {
  if (!isRenderFixtureEnabled()) notFound();

  return (
    <div className='mx-auto max-w-2xl px-6 py-24'>
      <h1 className='text-2xl font-semibold text-primary-token line-clamp-2'>
        {RENDERS_COPY.index.title}
      </h1>
      <p className='mt-2 text-sm text-secondary-token'>
        {RENDERS_COPY.index.description}
      </p>
      <p className='mt-1 text-xs text-quaternary-token'>
        {RENDERS_COPY.index.chromeHintPrefix}
        <code>?chrome=true</code>
        {RENDERS_COPY.index.chromeHintSuffix} <code>?width=375</code>
        {RENDERS_COPY.index.widthHintSuffix}
      </p>

      <div className='mt-8'>
        <h2 className='text-sm font-medium text-primary-token line-clamp-2'>
          {RENDERS_COPY.index.surfacesHeading}
        </h2>
        <div className='mt-3 grid gap-2'>
          {MARKETING_RENDER_ROUTE_SURFACES.map(surface => (
            <Link
              key={surface.id}
              href={surface.href}
              className='rounded-lg border border-white/8 bg-white/3 px-4 py-3 text-sm text-primary-token transition-colors hover:bg-white/6'
            >
              {surface.label}
            </Link>
          ))}
        </div>
      </div>

      <div className='mt-8 grid gap-2'>
        {states.map(state => (
          <Link
            key={state}
            href={`/renders/${state}`}
            className='rounded-lg border border-white/8 bg-white/3 px-4 py-3 text-sm text-primary-token transition-colors hover:bg-white/6'
          >
            {state}
          </Link>
        ))}
      </div>
    </div>
  );
}

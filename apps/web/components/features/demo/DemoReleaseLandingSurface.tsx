'use client';

import { buttonVariants } from '@jovie/ui';
import { useSearchParams } from 'next/navigation';
import type { SmartLinkCreditGroup } from '@/app/[username]/[slug]/_lib/data';
import { providerConfig } from '@/app/app/(shell)/dashboard/releases/config';
import { ReleaseLandingPage } from '@/app/r/[slug]/ReleaseLandingPage';
import {
  type DemoPersonaCredit,
  INTERNAL_DJ_DEMO_PERSONA,
} from '@/lib/demo-personas';
import { DemoClientProviders } from './DemoClientProviders';
import { DEMO_RELEASE_VIEW_MODELS } from './mock-release-data';

const RELEASE = DEMO_RELEASE_VIEW_MODELS[0];
const ARTIST = INTERNAL_DJ_DEMO_PERSONA.profile;
const CREDIT_LABELS: Record<DemoPersonaCredit['role'], string> = {
  featured_artist: 'Featured artist',
  producer: 'Producer',
  composer: 'Composer',
  remixer: 'Remixer',
  mix_engineer: 'Mix engineer',
  mastering_engineer: 'Mastering engineer',
  other: 'Additional credits',
};

const DEMO_CREDITS: readonly SmartLinkCreditGroup[] = (
  INTERNAL_DJ_DEMO_PERSONA.releases.find(item => item.id === RELEASE.id)
    ?.credits ?? []
).reduce<SmartLinkCreditGroup[]>((groups, credit, index) => {
  const entry = {
    artistId: `demo-credit-${index + 1}`,
    name: credit.name,
    handle: credit.name === ARTIST.displayName ? ARTIST.handle : null,
    role: credit.role,
    position: index + 1,
  };
  const group = groups.find(item => item.role === credit.role);
  if (group) {
    group.entries.push(entry);
    return groups;
  }
  groups.push({
    role: credit.role,
    label: CREDIT_LABELS[credit.role],
    entries: [entry],
  });
  return groups;
}, []);

export function DemoReleaseLandingSurface() {
  const searchParams = useSearchParams();
  const captureMode = searchParams.get('capture');

  if (captureMode === 'creator-menu') {
    return (
      <DemoClientProviders>
        <div data-testid='demo-showcase-release-landing'>
          <div className='flex min-h-screen items-center justify-center bg-surface-0 px-5 py-10'>
            <div
              className='w-full max-w-85 rounded-3xl border border-subtle bg-surface-1 p-5 shadow-popover'
              data-testid='demo-release-creator-capture'
            >
              <div className='rounded-3xl border border-subtle bg-surface-2 p-4'>
                <p className='text-center text-xs font-semibold text-tertiary-token'>
                  Creator Activation
                </p>
                <div className='mt-4 rounded-3xl bg-surface-1 px-4 py-5 text-center'>
                  <p className='text-mid font-semibold text-primary-token'>
                    {RELEASE.title}
                  </p>
                  <p className='mt-1 text-xs text-secondary-token'>
                    {ARTIST.displayName}
                  </p>
                </div>
                <div className='mt-5 flex justify-center'>
                  <a
                    href={`/${ARTIST.handle}/${RELEASE.slug}/sounds`}
                    className={buttonVariants({ size: 'lg' })}
                  >
                    Use this sound
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </DemoClientProviders>
    );
  }

  return (
    <DemoClientProviders>
      <div data-testid='demo-showcase-release-landing'>
        <ReleaseLandingPage
          alertsArtist={null}
          release={{
            title: RELEASE.title,
            artworkUrl: RELEASE.artworkUrl ?? null,
            releaseDate: RELEASE.releaseDate ?? null,
          }}
          artist={{
            name: ARTIST.displayName,
            handle: ARTIST.handle,
            avatarUrl: ARTIST.avatarSrc,
          }}
          providers={RELEASE.providers.map(provider => ({
            key: provider.key,
            label: provider.label,
            accent: providerConfig[provider.key]?.accent,
            url: provider.url,
          }))}
          credits={[...DEMO_CREDITS]}
          soundsUrl={`/${ARTIST.handle}/${RELEASE.slug}/sounds`}
          initialMenuOpen={false}
        />
      </div>
    </DemoClientProviders>
  );
}

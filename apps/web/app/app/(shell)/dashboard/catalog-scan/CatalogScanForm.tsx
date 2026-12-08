'use client';

import { Button } from '@jovie/ui';
import { useActionState } from 'react';
import { ContentSectionHeader } from '@/components/molecules/ContentSectionHeader';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import type { CatalogScanResult } from './actions';

type ProviderResult = Extract<
  CatalogScanResult,
  { status: 'scanned' }
>['appleMusic'];

function ProviderCatalog({
  name,
  result,
}: {
  name: string;
  result: ProviderResult;
}) {
  return (
    <section className='min-w-0'>
      <h2 className='line-clamp-2 text-balance text-app font-medium text-primary-token'>
        {name}
      </h2>
      {result.status === 'disconnected' && (
        <p className='text-pretty'>
          No {name} artist is linked to this profile.
        </p>
      )}
      {result.status === 'unavailable' && (
        <p className='text-pretty'>
          {name} is unavailable. Try scanning again later.
        </p>
      )}
      {result.status === 'loaded' &&
        (result.releases.length === 0 ? (
          <p className='text-pretty'>No releases found on {name}.</p>
        ) : (
          <>
            {result.limited && (
              <p className='text-pretty'>
                Showing up to the first 25 releases.
              </p>
            )}
            <ul className='mt-2 divide-y divide-subtle'>
              {result.releases.map(release => (
                <li
                  key={release.id}
                  className='flex flex-wrap justify-between gap-x-3 py-2'
                >
                  <span className='wrap-break-word text-primary-token'>
                    {release.title}
                  </span>
                  {release.releaseDate && (
                    <time dateTime={release.releaseDate}>
                      {release.releaseDate}
                    </time>
                  )}
                </li>
              ))}
            </ul>
          </>
        ))}
    </section>
  );
}

export function CatalogScanForm({
  canScan,
  scan,
}: {
  canScan: boolean;
  scan: () => Promise<CatalogScanResult>;
}) {
  const [result, action, pending] = useActionState<CatalogScanResult | null>(
    scan,
    null
  );

  return (
    <ContentSurfaceCard as='section' className='overflow-hidden'>
      <form action={action}>
        <ContentSectionHeader
          title='Catalog Scan'
          subtitle='Find releases on Apple Music and MusicBrainz for this artist profile.'
          subtitleClassName='whitespace-normal'
          actions={
            canScan && (
              <Button type='submit' size='sm' disabled={pending}>
                {pending ? 'Scanning…' : 'Scan Catalog'}
              </Button>
            )
          }
        />
      </form>
      <div className='p-4 text-app text-secondary-token'>
        <p role='status'>
          {pending && 'Scanning linked catalogs…'}
          {!pending && result?.status === 'scanned' && 'Catalog scan finished.'}
        </p>
        {!canScan && (
          <p className='text-pretty'>
            Select an artist profile to start a scan.
          </p>
        )}
        {result?.status === 'profile-changed' && (
          <p className='text-pretty' role='alert'>
            The active profile is unavailable or has changed. Refresh the page
            and try again.
          </p>
        )}
        {result?.status === 'scanned' && (
          <div className='grid gap-4 md:grid-cols-2' aria-busy={pending}>
            <ProviderCatalog name='Apple Music' result={result.appleMusic} />
            <ProviderCatalog name='MusicBrainz' result={result.musicBrainz} />
          </div>
        )}
      </div>
    </ContentSurfaceCard>
  );
}

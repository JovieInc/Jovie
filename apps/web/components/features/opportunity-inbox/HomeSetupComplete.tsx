'use client';

import { Button } from '@jovie/ui';
import Link from 'next/link';
import { APP_ROUTES } from '@/constants/routes';
import { HomeCatalogOverview } from './HomeCatalogOverview';
import { useHomeCatalog } from './useHomeCatalog';

export interface HomeSetupStep {
  readonly label: string;
  readonly description: string;
  readonly complete: boolean;
}

/** Finished setup is not a task (JOV-12615), so Home says nothing about it:
 * no checklist, no "Setup Complete" chip. The next release is the only call
 * to action, and every setup field stays in Settings.
 */
function HomePlanNextRelease() {
  return (
    <section
      aria-labelledby='home-chat-heading'
      className='w-full space-y-8'
      data-testid='opportunity-inbox-empty-state'
      data-home-setup='true'
      data-home-setup-state='complete'
    >
      <header className='space-y-2'>
        <h2
          id='home-chat-heading'
          className='text-balance text-lg font-semibold text-primary-token'
        >
          Plan Your Next Release
        </h2>
        <p className='text-pretty text-sm text-secondary-token'>
          Start with what you’re releasing, when it’s coming out, and what you
          need help with.
        </p>
      </header>
      <Button asChild variant='primary'>
        <Link href={APP_ROUTES.CHAT}>Start Chat</Link>
      </Button>
      <div>
        <Button asChild variant='link' size='sm'>
          <Link href={`${APP_ROUTES.DASHBOARD}?view=done`}>
            View Completed Work
          </Link>
        </Button>
      </div>
    </section>
  );
}

function HomeFromCatalog({ profileId }: { readonly profileId: string }) {
  const state = useHomeCatalog(profileId);
  if (state.status === 'loading') {
    return (
      <div
        aria-busy='true'
        className='mx-auto w-full max-w-(--system-b-home-column-max-width) flex-1'
        data-testid='home-catalog-loading'
      />
    );
  }
  if (state.status === 'none') return <HomePlanNextRelease />;
  return <HomeCatalogOverview catalog={state.catalog} />;
}

/** A finished account leads with its own catalog (JOV-17992). Without a
 * profile, or with no released music to show, Home asks for the next release.
 */
export function HomeSetupComplete({
  profileId,
}: {
  readonly profileId?: string | null;
}) {
  if (!profileId) return <HomePlanNextRelease />;
  return <HomeFromCatalog profileId={profileId} />;
}

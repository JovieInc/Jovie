'use client';

import { Button } from '@jovie/ui';
import Link from 'next/link';
import { APP_ROUTES } from '@/constants/routes';

export interface HomeSetupStep {
  readonly label: string;
  readonly description: string;
  readonly complete: boolean;
}

/** Finished setup is not a task (JOV-12615), so Home says nothing about it:
 * no checklist, no "Setup Complete" chip. The next release is the only call
 * to action, and every setup field stays in Settings.
 */
export function HomeSetupComplete() {
  return (
    <section
      aria-labelledby='home-chat-heading'
      className='w-full max-w-xl space-y-8'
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
        <Link href={APP_ROUTES.CHAT}>Start A Chat</Link>
      </Button>
      <div>
        <Link
          href={`${APP_ROUTES.DASHBOARD}?view=done`}
          className='focus-ring-themed inline-flex min-h-12 items-center rounded-md text-app text-secondary-token hover:text-primary-token'
        >
          View Completed Work
        </Link>
      </div>
    </section>
  );
}

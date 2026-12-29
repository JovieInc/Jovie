'use client';

import { Button, Input } from '@jovie/ui';
import { ArrowUp } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { ReleaseArtworkThumb } from '@/components/atoms/ReleaseArtworkThumb';
import { ApprovalSlot } from '@/components/jovie/approval/ApprovalSlot';
import { ContentMetricRow } from '@/components/molecules/ContentMetricRow';
import { VisitorNotice } from '@/components/molecules/VisitorNotice';
import {
  CardFailureBar,
  useAskBoxCardFailure,
} from '@/components/organisms/CardFailureProvider';
import { APP_ROUTES } from '@/constants/routes';
import { formatReleaseDate } from '@/lib/discography/formatting';
import styles from './HomeCatalogOverview.module.css';
import type { HomeCatalog, HomeRow, HomeStat } from './home-catalog';

const numberFormatter = new Intl.NumberFormat();
const PLAN_NEXT_PROMPT = 'Help me plan my next release.';

function chatHref(message: string): string {
  return `${APP_ROUTES.CHAT}?q=${encodeURIComponent(message)}`;
}

function HomeGroup({
  id,
  heading,
  rows,
  href,
}: {
  readonly id: string;
  readonly heading: string;
  readonly rows: readonly HomeRow[];
  readonly href: string;
}) {
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby={id} className='space-y-1'>
      <h2
        id={id}
        className='text-balance text-xs font-medium text-tertiary-token'
      >
        {heading}
      </h2>
      <ul>
        {rows.map(row => (
          <li key={row.id}>
            <Link
              href={href}
              className='focus-ring-themed -mx-2 flex min-h-11 items-center justify-between gap-4 rounded-md px-2 text-sm hover:bg-surface-1 sm:min-h-9'
            >
              <span className='min-w-0 truncate text-primary-token'>
                {row.title}
              </span>
              {row.detail ? (
                <span className='shrink-0 text-xs tabular-nums text-secondary-token'>
                  {row.detail}
                </span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function HomeLast30Days({ stats }: { readonly stats: readonly HomeStat[] }) {
  if (stats.length === 0) return null;
  return (
    <section aria-labelledby='home-last-30-days' className='space-y-1'>
      <h2
        id='home-last-30-days'
        className='text-balance text-xs font-medium text-tertiary-token'
      >
        Last 30 Days
      </h2>
      {stats.map(stat => (
        <ContentMetricRow
          key={stat.id}
          label={stat.label}
          value={numberFormatter.format(stat.value)}
          className='min-h-9 rounded-none bg-transparent px-0 py-0'
          labelClassName='text-sm font-normal'
          valueClassName='text-sm font-normal text-secondary-token'
        />
      ))}
    </section>
  );
}

/** The box to ask Jovie: every Home case ends with it, and it starts a chat. */
export function HomeAskJovie() {
  const router = useRouter();
  const cardFailed = useAskBoxCardFailure();
  const [message, setMessage] = useState('');
  const trimmed = message.trim();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!trimmed) return;
    router.push(chatHref(trimmed));
  };

  return (
    <div
      className='sticky bottom-4 mt-auto pt-10 before:mask-t-from-0%'
      data-testid='home-ask-jovie'
    >
      {/* An approval waits while something is typed. */}
      <ApprovalSlot busy={!!trimmed}>
        {cardFailed ? (
          <CardFailureBar />
        ) : (
          <form onSubmit={submit}>
            <label htmlFor='home-ask-jovie-input' className='sr-only'>
              Ask Jovie
            </label>
            <Input
              id='home-ask-jovie-input'
              inputSize='lg'
              autoComplete='off'
              placeholder='Ask Jovie anything'
              value={message}
              onChange={event => setMessage(event.target.value)}
              trailing={
                <Button
                  type='submit'
                  size='icon-sm'
                  variant='secondary'
                  aria-label='Send To Jovie'
                >
                  <ArrowUp className='size-4' aria-hidden />
                </Button>
              }
            />
          </form>
        )}
      </ApprovalSlot>
    </div>
  );
}

/** Home for an artist with a catalog and nothing planned (JOV-17992). Their
 * own release leads; every group below it is left out when it is empty.
 */
export function HomeCatalogOverview({
  catalog,
}: {
  readonly catalog: HomeCatalog;
}) {
  const { lead, waiting, jovieDoing, last30Days } = catalog;
  const eyebrow = lead.weeklyClicks
    ? 'Most Opened This Week'
    : 'Your Newest Release';
  const summary = lead.weeklyClicks
    ? `${numberFormatter.format(lead.weeklyClicks)} link ${lead.weeklyClicks === 1 ? 'click' : 'clicks'} in the last 7 days. Nothing new is planned yet.`
    : `${lead.releaseDate ? `Out ${formatReleaseDate(lead.releaseDate)}. ` : ''}Nothing new is planned yet.`;

  return (
    <section
      aria-labelledby='home-lead-heading'
      className={`${styles.catalog} mx-auto flex w-full max-w-xl flex-1 flex-col gap-10`}
      data-testid='opportunity-inbox-empty-state'
      data-home-setup='true'
      data-home-setup-state='complete'
      data-home-case='catalog'
    >
      <div className='flex flex-col gap-5 sm:flex-row sm:items-center'>
        <ReleaseArtworkThumb
          src={lead.artworkUrl}
          alt={`${lead.title} artwork`}
          size={160}
          fallbackIconClass='h-8 w-8'
        />
        <div className='min-w-0 space-y-2'>
          <p className='text-xs text-tertiary-token'>{eyebrow}</p>
          <h2
            id='home-lead-heading'
            className='text-balance text-2xl font-semibold text-primary-token'
          >
            {lead.title}
          </h2>
          <p className='text-pretty text-sm text-secondary-token'>{summary}</p>
          <div className='flex flex-wrap gap-2 pt-2'>
            <Button asChild variant='primary' size='sm'>
              <Link href={chatHref(PLAN_NEXT_PROMPT)}>Plan the Next One</Link>
            </Button>
            {lead.visitorBlocker ? (
              <VisitorNotice blocker={lead.visitorBlocker} />
            ) : lead.smartLinkPath ? (
              <Button asChild variant='secondary' size='sm'>
                <a href={lead.smartLinkPath} target='_blank' rel='noreferrer'>
                  Open Page
                </a>
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      <HomeGroup
        id='home-waiting-for-you'
        heading='Waiting for You'
        rows={waiting}
        href={APP_ROUTES.TASKS}
      />
      <HomeGroup
        id='home-jovie-is-doing'
        heading='Jovie Is Doing'
        rows={jovieDoing}
        href={APP_ROUTES.TASKS}
      />
      <HomeLast30Days stats={last30Days} />
      <HomeAskJovie />
    </section>
  );
}

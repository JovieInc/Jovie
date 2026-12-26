'use client';

import { Button, Input } from '@jovie/ui';
import { ArrowUp } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { ReleaseArtworkThumb } from '@/components/atoms/ReleaseArtworkThumb';
import { APP_ROUTES } from '@/constants/routes';
import { formatReleaseDateShort } from '@/lib/discography/formatting';
import styles from './HomeCatalogOverview.module.css';
import { HomeDock } from './HomeDock';
import {
  HOME_ACTIVITY,
  type HomeCatalog,
  type HomeRow,
  type HomeStat,
} from './home-catalog';

const numberFormatter = new Intl.NumberFormat();
const PLAN_NEXT_PROMPT = 'Help me plan my next release.';

function chatHref(message: string): string {
  return `${APP_ROUTES.CHAT}?q=${encodeURIComponent(message)}`;
}

function HomeGroup({
  id,
  heading,
  rows,
}: {
  readonly id: string;
  readonly heading: string;
  readonly rows: readonly HomeRow[];
}) {
  if (!rows.length) return null;
  return (
    <section aria-labelledby={id}>
      <h2
        id={id}
        className='h-6 text-balance text-sm font-medium text-primary-token'
      >
        {heading}{' '}
        <span className='tabular-nums text-secondary-token'>{rows.length}</span>
      </h2>
      <ul>
        {rows.map(row => (
          <li key={row.id}>
            <Link
              href={`${APP_ROUTES.TASKS}?task=${encodeURIComponent(row.id)}`}
              className={`${styles.row} focus-ring-themed -mx-2 rounded-md px-2 text-sm hover:bg-surface-1`}
            >
              <span className='truncate text-primary-token'>
                {row.title.replace(/\p{L}/u, letter => letter.toUpperCase())}
              </span>
              <span className='text-xs tabular-nums text-secondary-token'>
                {row.detail}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function HomeActivity({ stats }: { readonly stats: readonly HomeStat[] }) {
  if (!stats.length) return null;
  return (
    <section aria-labelledby='home-activity'>
      <h2
        id='home-activity'
        className='h-6 text-balance text-sm font-medium text-primary-token'
      >
        {HOME_ACTIVITY.heading}
      </h2>
      {stats.map(stat => (
        <div
          key={stat.id}
          className={`${styles.row} text-sm text-primary-token`}
        >
          <span className='tabular-nums'>{stat.label}</span>
          <span className='tabular-nums text-secondary-token'>
            {numberFormatter.format(stat.value)}
          </span>
        </div>
      ))}
    </section>
  );
}

/** The box to ask Jovie: every Home case ends with it, and it starts a chat. */
export function HomeAskJovie() {
  const router = useRouter();
  const [message, setMessage] = useState('');
  const trimmed = message.trim();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!trimmed) return;
    router.push(chatHref(trimmed));
  };

  return (
    <form onSubmit={submit} data-testid='home-ask-jovie'>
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
  );
}

export function HomeCatalogOverview({
  catalog,
}: {
  readonly catalog: HomeCatalog;
}) {
  const { lead, waiting, jovieDoing, sinceYesterday } = catalog;
  const days = lead?.daysUntil;
  return (
    <section
      aria-label='Home'
      className={styles.catalog}
      data-testid='opportunity-inbox-empty-state'
      data-home-setup='true'
      data-home-setup-state='complete'
      data-home-case='catalog'
    >
      {lead ? (
        <div className={styles.lead}>
          <ReleaseArtworkThumb
            src={lead.artworkUrl}
            alt={`${lead.title} artwork`}
            size={96}
            fallbackIconClass='size-8'
          />
          <div className='min-w-0 space-y-2'>
            <h2 className='text-balance text-xl font-semibold text-primary-token sm:text-2xl'>
              {lead.title}
              {days
                ? ` is out in ${days} ${days === 1 ? 'day' : 'days'}`
                : lead.releaseDate
                  ? `, out ${formatReleaseDateShort(lead.releaseDate)}`
                  : null}
            </h2>
            <p className='text-pretty text-sm text-secondary-token'>
              {days
                ? 'Check your links before release day.'
                : 'Set your next release date.'}
            </p>
            <Button asChild variant='primary' size='sm'>
              {days ? (
                <Link href={lead.smartLinkPath}>Review links</Link>
              ) : (
                <Link href={chatHref(PLAN_NEXT_PROMPT)}>
                  Plan the next release
                </Link>
              )}
            </Button>
          </div>
        </div>
      ) : null}
      <HomeGroup id='home-waiting' heading='Needs you' rows={waiting} />
      <HomeGroup id='home-doing' heading='Jovie is doing' rows={jovieDoing} />
      <HomeActivity stats={sinceYesterday} />
      <HomeDock>
        <HomeAskJovie />
      </HomeDock>
    </section>
  );
}

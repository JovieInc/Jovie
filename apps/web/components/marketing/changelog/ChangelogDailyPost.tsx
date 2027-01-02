'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { APP_ROUTES } from '@/constants/routes';
import { CHANGELOG_COPY } from '@/data/marketing/changelogCopy';
import {
  type CustomerChangelogEntry,
  formatCustomerChangelogDate,
  groupCustomerChangelogByDay,
} from '@/lib/customer-changelog';
import { MarketingWords } from '../MarketingFeatureLayouts';
import { ChangelogDayRow, changelogVersionHref } from './ChangelogDayRow';
import { ChangelogEntryMedia } from './CustomerChangelogArchive';

export interface ChangelogNeighbor {
  readonly version: string;
  readonly title: string;
}

/**
 * One day of updates as a page: the day's first update is the headline, its
 * picture follows, and the rest of the day reads below it exactly as it does
 * on /changelog. Plain words only; no paths, versions or developer badges.
 */
export function ChangelogDailyPost({
  entries,
  older,
  newer,
}: Readonly<{
  /** The day's published updates, lead first. Never empty. */
  entries: readonly [CustomerChangelogEntry, ...CustomerChangelogEntry[]];
  older?: ChangelogNeighbor;
  newer?: ChangelogNeighbor;
}>) {
  const [lead, ...rest] = entries;
  const copy = CHANGELOG_COPY.daily;
  return (
    <article
      className='changelog-entry'
      aria-labelledby='changelog-entry-title'
    >
      <header className='changelog-entry__header'>
        <Link href={APP_ROUTES.CHANGELOG} className='changelog-entry__back'>
          <ArrowLeft aria-hidden='true' size={16} />
          {copy.all}
        </Link>
        <MarketingWords
          hero
          headingId='changelog-entry-title'
          title={lead.title}
          support={lead.explanation || lead.summary}
        />
        <time dateTime={lead.date} className='changelog-entry__date'>
          {formatCustomerChangelogDate(lead.date)}
        </time>
      </header>
      <ChangelogEntryMedia media={lead.media} />
      {lead.supporting.length > 0 ? (
        <ul className='changelog-post__list'>
          {lead.supporting.map(item => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : null}
      {rest.length > 0 ? (
        <div className='changelog-entry__rest'>
          <h2 className='truncate'>{copy.sameDay}</h2>
          {groupCustomerChangelogByDay(rest).map(day => (
            <ChangelogDayRow
              key={day.date}
              day={day}
              renderMedia={media => <ChangelogEntryMedia media={media} />}
            />
          ))}
        </div>
      ) : null}
      <nav
        aria-label={CHANGELOG_COPY.release.navigationLabel}
        className='changelog-entry__nav'
      >
        {[
          [copy.older, older],
          [copy.newer, newer],
        ].map(([label, neighbor]) =>
          neighbor && typeof neighbor === 'object' ? (
            <Link
              key={neighbor.version}
              href={changelogVersionHref(neighbor.version)}
            >
              <span>{String(label)}</span>
              {neighbor.title}
            </Link>
          ) : null
        )}
      </nav>
    </article>
  );
}

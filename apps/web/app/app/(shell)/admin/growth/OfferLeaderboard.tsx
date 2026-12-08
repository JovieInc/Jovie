import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { GOLDEN_PATH_MIN_SAMPLE } from '@/lib/acquisition/artist-offer-funnel';
import type { OfferLeaderboardRow } from '@/lib/acquisition/artist-offer-funnel.server';

const percent = new Intl.NumberFormat('en-US', {
  style: 'percent',
  maximumFractionDigits: 2,
});

export function OfferLeaderboard({
  offers,
}: Readonly<{ offers: readonly OfferLeaderboardRow[] | null }>) {
  return (
    <ContentSurfaceCard surface='details'>
      <section
        aria-labelledby='offer-leaderboard-title'
        className='space-y-2 p-3'
      >
        <h2
          id='offer-leaderboard-title'
          className='line-clamp-2 text-app font-semibold text-primary-token'
        >
          Offer Leaderboard
        </h2>
        <p className='text-pretty text-app text-secondary-token'>
          First-touch journeys from the last 28 days, ranked by observed paid
          conversion. Each offer needs {GOLDEN_PATH_MIN_SAMPLE} consented visits
          to rank.
        </p>
        {offers === null && (
          <p className='text-pretty text-app text-secondary-token'>
            Offer results are unavailable. Reload to try again.
          </p>
        )}
        {offers && offers.length === 0 && (
          <p className='text-pretty text-app text-secondary-token'>
            No tagged offers in this window.
          </p>
        )}
        {offers && offers.length > 0 && (
          <ol
            aria-labelledby='offer-leaderboard-title'
            className='divide-y divide-subtle text-app'
          >
            {offers.map(({ offerVersion, visits, paid, paidRate }, index) => (
              <li
                key={offerVersion}
                className='flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-1.5'
              >
                <div className='flex min-w-0 items-baseline gap-x-2'>
                  <span className='shrink-0 text-secondary-token tabular-nums'>
                    {paidRate === null ? 'Unranked' : `#${index + 1}`}
                  </span>
                  <span className='break-all font-medium text-primary-token'>
                    {offerVersion}
                  </span>
                </div>
                <div className='flex flex-wrap gap-x-3 text-secondary-token tabular-nums'>
                  <span className='tabular-nums'>{visits} visits</span>
                  <span className='tabular-nums'>{paid} paid</span>
                  <span className='tabular-nums'>
                    {paidRate === null
                      ? 'Low sample'
                      : `${percent.format(paidRate)} paid rate`}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )}
        <p className='text-pretty text-app text-secondary-token'>
          To compare offers, add a distinct <code>offer_version</code> tag to
          each offer’s first-touch link, such as{' '}
          <code className='break-all'>
            /start?offer_version=artist-profile-v1
          </code>
          .
        </p>
      </section>
    </ContentSurfaceCard>
  );
}

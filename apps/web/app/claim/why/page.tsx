import { Button } from '@jovie/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { HomepageQueryProvider } from '@/app/(home)/HomepageQueryProvider';
import { MarketingWords } from '@/components/marketing/MarketingFeatureLayouts';
import { MarketingHeader } from '@/components/site/MarketingHeader';
import { routeDoor } from '@/lib/availability/doors';
import { requireDoor } from '@/lib/availability/server';
import { getPublicPriceClaim, HOMEPAGE_OFFER } from '@/lib/billing/offer-truth';
import { buildFaqSchema } from '@/lib/constants/schemas';
import { ClaimArtistSearch } from '../ClaimArtistSearch';
import { demo, resolveArtist } from './artist';
import { ClaimPhone } from './ClaimPhone';
import './why.css';

const title = 'Is this your page?';
const claimAction = 'Claim your profile';
const stepsHeading = 'Make it yours.';
const faqHeading = 'Good to know.';
const description =
  'We built it from public listings, like Spotify and Apple Music.';
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/claim/why' },
  robots: { index: true, follow: true },
};

const free = getPublicPriceClaim('free');
const pro = getPublicPriceClaim('pro');
const steps = [
  ['Sign in', 'With a code we email you.'],
  [
    'Show it’s you',
    'Put a short code in your bio, so nobody else can claim it.',
  ],
  ['It’s yours', 'A person checks the code within 24 hours.'],
];
const questions = [
  {
    question: 'Why did you make it?',
    answer:
      'So people who search your name find your music. Jovie is made in Los Angeles by Tim White.',
  },
  {
    question: 'What does it cost?',
    answer: `Nothing. ${pro.displayName} is ${pro.priceLabel} a month, and you can say no to it.`,
  },
  {
    question: 'Are you collecting my fans’ emails?',
    answer: 'No. Nobody can sign up on your page until you claim it.',
  },
  {
    question: 'What if I do nothing?',
    answer: 'It stays up, marked as unclaimed.',
  },
  {
    question: 'What if someone else claimed it?',
    answer: 'Report the page as impersonation, and we’ll check who’s who.',
    link: 'Report the page',
    href: '/report',
  },
  {
    question: 'Can I have it taken down?',
    answer: 'Yes. Write to privacy@jov.ie. You don’t need an account.',
    link: 'privacy@jov.ie',
    href: 'mailto:privacy@jov.ie',
  },
];

export default async function ClaimWhyPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ profile?: string | string[] }> }>) {
  await requireDoor(routeDoor('/claim/why'));
  const artist = await resolveArtist((await searchParams).profile);
  const cta = { href: artist.href, label: claimAction };
  const action = (
    <Button asChild size='marketing' className='mt-6'>
      <Link href={cta.href}>{cta.label}</Link>
    </Button>
  );
  return (
    <div className='why-page bg-base text-primary-token' data-public-page-shell>
      <MarketingHeader canonicalMarketing primaryCta={cta} />
      <main>
        <section className='why-hero text-center'>
          <MarketingWords
            hero
            headingId='why-title'
            title={title}
            support={description}
          />
          {artist === demo ? (
            <div
              className='mx-auto mt-6 max-w-sm scroll-mt-24 px-5 text-start'
              id='find-artist'
            >
              <HomepageQueryProvider>
                <ClaimArtistSearch />
              </HomepageQueryProvider>
            </div>
          ) : (
            action
          )}
          <p className='mt-4 px-3 text-pretty text-xs text-secondary-token sm:text-sm'>
            {HOMEPAGE_OFFER.note.replace(/\.$/u, '')}, and never your Spotify
            password.
          </p>
          <ClaimPhone artist={artist} />
        </section>
        <section className='mx-auto mt-24 max-w-5xl px-6 md:mt-32'>
          <h2 className='text-balance'>{stepsHeading}</h2>
          <ol className='mt-12 grid gap-9 md:mt-16 md:grid-cols-3 md:text-center'>
            {steps.map(([name, body], i) => (
              <li key={name}>
                <span className='why-number tabular-nums text-sm font-semibold'>
                  {i + 1}
                </span>
                <h3 className='mt-3 text-balance text-lg font-semibold'>
                  {name}
                </h3>
                <p className='mt-1 text-secondary-token md:mx-auto md:max-w-64 md:text-balance'>
                  {body}
                </p>
              </li>
            ))}
          </ol>
        </section>
        <section className='mx-auto mt-40 max-w-4xl px-6 md:mt-56 md:px-12'>
          <h2 className='text-balance'>{faqHeading}</h2>
          <script type='application/ld+json'>
            {buildFaqSchema(questions)}
          </script>
          <dl className='mt-4 md:mt-8'>
            {questions.map(({ question, answer, link, href }) => {
              const [before, after] = link ? answer.split(link) : [answer];
              return (
                <div key={question} className='why-answer py-7'>
                  <dt className='text-lg font-semibold'>{question}</dt>
                  <dd className='mt-2 text-secondary-token md:text-lg'>
                    {before}
                    {href && (
                      <a className='underline underline-offset-4' href={href}>
                        {link}
                      </a>
                    )}
                    {after}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
        <section className='why-close text-center'>
          <MarketingWords
            headingId='why-close-title'
            title='Claim your name.'
            support={`Your profile is ${free.displayName.toLowerCase()}.`}
          />
          {action}
        </section>
      </main>
    </div>
  );
}

'use client';

import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { MusicServiceDial } from '@/components/features/release/MusicServiceDial';
import { ReleaseArtworkImage } from '@/components/features/release/ReleaseArtworkImage';
import { ReleaseCountdown } from '@/components/features/release/ReleaseCountdown';
import { MarketingPageShell } from '@/components/marketing/MarketingPageShell';
import { PRE_SAVE_STORY as copy } from '@/components/marketing/storybook/preSaveStoryCopy';
import { Mark } from '@/lib/brand/primitives';
import { buildFaqSchema } from '@/lib/constants/schemas';
import styles from './PreSaveStoryLanding.module.css';

function Claim() {
  return (
    <Link
      className='public-action-primary mt-5'
      href={copy.claim.href}
      prefetch={false}
    >
      {copy.claim.label}
    </Link>
  );
}

function ReleasePhone({ out = false }: { readonly out?: boolean }) {
  const { release } = copy;
  return (
    <div className={styles.phone} inert>
      <div className='absolute inset-x-6 top-5 flex justify-between opacity-80'>
        <ChevronLeft size={16} />
        <Mark size={16} />
      </div>
      <div className='mx-auto max-w-64'>
        <ReleaseArtworkImage
          src={release.artwork}
          alt=''
          size={256}
          priority={!out}
          className='max-w-full'
        />
      </div>
      <p className='mt-5 text-2xl font-semibold tracking-tight'>
        {release.title}
      </p>
      <p className='mt-1 text-sm text-secondary-token'>{release.artist}</p>
      {out ? (
        <MusicServiceDial
          providers={copy.providers}
          initialKey='spotify'
          utmParams={{}}
          onStream={() => undefined}
        />
      ) : (
        <div className='mt-10'>
          <div className='rounded-xl border border-default bg-white/5 py-2'>
            <ReleaseCountdown releaseDate={new Date(release.date)} compact />
          </div>
          <span className='public-action-primary mt-3 w-full'>
            {copy.updates}
          </span>
        </div>
      )}
    </div>
  );
}

export function PreSaveStoryLanding() {
  return (
    <MarketingPageShell className={styles.page}>
      <script type='application/ld+json'>
        {buildFaqSchema([...copy.faq])}
      </script>
      <section data-accent='ultra' className='px-4 pt-10 md:pt-14'>
        <h1 className='text-balance line-clamp-2'>
          {copy.headline[0]} <br />
          {copy.headline[1]}
        </h1>
        <p>{copy.lead}</p>
        <Claim />
        <ReleasePhone />
      </section>
      <section data-accent='ultra' className={styles.comparison}>
        <h2 className='text-balance line-clamp-2'>
          {copy.comparison[0]} <br />
          {copy.comparison[1]}
        </h2>
        <p>{copy.summary}</p>
        <div className='mt-12 grid justify-items-center md:justify-items-start gap-5 text-left md:mt-16 md:grid-cols-2 md:gap-7'>
          {copy.cards.map(card => (
            <div key={card.title} className={styles.card}>
              <h3 className='text-balance'>{card.title}</h3>
              <ul className='mt-6 list-disc space-y-4 pl-5'>
                {card.points.map(point => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
      <section data-accent='ultra' className={styles.playback}>
        <h2 className='text-balance line-clamp-2'>{copy.playback}</h2>
        <p>{copy.playbackLead}</p>
        <ReleasePhone out />
      </section>
      <section data-accent='ultra' className='mx-auto max-w-3xl px-6'>
        <h2 className='mb-4 text-balance line-clamp-2'>{copy.faqTitle}</h2>
        {copy.faq.map(({ question, answer }) => (
          <div key={question} className={styles.answer}>
            <h3 className='text-balance'>{question}</h3>
            <p className='mt-3 text-secondary-token'>{answer}</p>
          </div>
        ))}
      </section>
      <section data-accent='ultra' className={styles.closing}>
        <h2 className='text-balance line-clamp-2'>{copy.closing}</h2>
        <p>{copy.closingLead}</p>
        <Claim />
      </section>
    </MarketingPageShell>
  );
}

// @coverage-via apps/web/tests/unit/marketing/component-registry.test.ts
import type { ReactNode } from 'react';
import type {
  ArtistProfileLandingCopy,
  ArtistProfileLandingOutcomeCard,
  ArtistProfileMode,
} from '@/data/artistProfileCopy';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import { MarketingPhoneImage } from '../MarketingPhoneImage';
import './ArtistProfileOutcomesCarousel.css';
import { ArtistProfileOutcomePay } from './ArtistProfileOutcomePay';
import { ArtistProfilePhoneFrame } from './ArtistProfilePhoneFrame';
import { ArtistProfileSectionHeader } from './ArtistProfileSectionHeader';
import { ArtistProfileSectionShell } from './ArtistProfileSectionShell';

interface ArtistProfileOutcomesCarouselProps {
  readonly outcomes: ArtistProfileLandingCopy['outcomes'];
  /** Show each outcome as the profile state that delivers it. */
  readonly modes?: readonly ArtistProfileMode[];
}

/** The profile on a phone in the state that delivers each outcome. */
const OUTCOME_STATES: Partial<
  Record<
    ArtistProfileLandingOutcomeCard['id'],
    {
      readonly modeId: ArtistProfileMode['id'];
      /** The captured profile state; without one, the live pay sheet over the profile. */
      readonly shot?: { readonly scenarioId: string; readonly alt: string };
    }
  >
> = {
  'straight-to-listen': {
    modeId: 'release-day',
    shot: {
      scenarioId: 'demo-artist-profile-release-mobile',
      alt: "Ivo Lindqvist's Jovie profile leading with Night Ferry and a Listen now button.",
    },
  },
  'local-dates-first': {
    modeId: 'touring',
    shot: {
      scenarioId: 'demo-artist-profile-shows-mobile',
      alt: "Ivo Lindqvist's Jovie profile listing upcoming shows with ticket buttons.",
    },
  },
  'support-without-friction': {
    modeId: 'live-support',
  },
  'capture-the-fan': {
    modeId: 'upcoming-release',
    shot: {
      scenarioId: 'demo-artist-profile-upcoming-mobile',
      alt: "Ivo Lindqvist's Jovie profile before Paper Satellites is out, with a Get Updates button.",
    },
  },
};

function OutcomeList({
  className,
  children,
}: Readonly<{ className: string; children: ReactNode }>) {
  return (
    <ol
      data-testid='artist-profile-outcomes-grid'
      className={className}
      aria-label='Audience Outcomes'
    >
      {children}
    </ol>
  );
}

function OutcomePhones({
  cards,
  modes,
}: Readonly<{
  cards: readonly ArtistProfileLandingOutcomeCard[];
  modes: readonly ArtistProfileMode[];
}>) {
  return (
    <OutcomeList className='ap-outcomes__phones'>
      {cards.map(card => {
        const state = OUTCOME_STATES[card.id];
        const mode = modes.find(entry => entry.id === state?.modeId);
        return (
          <li
            key={card.id}
            data-testid='artist-profile-outcome-card'
            className='ap-outcomes__phone'
            data-mode={state?.modeId}
          >
            {state ? (
              <ArtistProfilePhoneFrame size='fluid' cropBelowDesktop>
                {state.shot ? (
                  <MarketingPhoneImage
                    fill
                    scenarioId={state.shot.scenarioId}
                    altOverride={state.shot.alt}
                    sizes='(min-width: 1024px) 276px, (min-width: 640px) 44vw, 92vw'
                    className='ap-outcomes__shot'
                  />
                ) : (
                  <>
                    <MarketingPhoneImage
                      fill
                      scenarioId='demo-artist-profile-release-mobile'
                      altOverride=''
                      sizes='(min-width: 1024px) 276px, (min-width: 640px) 44vw, 92vw'
                      className='ap-outcomes__behind'
                    />
                    <div className='ap-outcomes__sheet'>
                      <ArtistProfileOutcomePay />
                    </div>
                  </>
                )}
              </ArtistProfilePhoneFrame>
            ) : null}
            <h3 className='ap-outcomes__title mt-6 text-balance text-xl font-semibold text-primary-token'>
              {card.title}
            </h3>
            <p className='mt-2 text-pretty text-app leading-relaxed text-secondary-token'>
              {mode?.description ?? card.description}
            </p>
          </li>
        );
      })}
    </OutcomeList>
  );
}

export function ArtistProfileOutcomesCarousel({
  outcomes,
  modes,
}: Readonly<ArtistProfileOutcomesCarouselProps>) {
  const ledgerRows = outcomes.landingCards.slice(0, 4);

  if (modes) {
    return (
      <ArtistProfileSectionShell
        sectionId='feature-grid'
        sectionVariant='4-equal'
        sectionOwner='apps/web/components/marketing/artist-profile/ArtistProfileOutcomesCarousel.tsx'
        className='ap-outcomes--phones'
        penContractId={MARKETING_PEN_CONTRACT_IDS.section.featureGrid}
      >
        <ArtistProfileSectionHeader
          align='left'
          headline={outcomes.headline}
          body={outcomes.body}
        />
        <OutcomePhones cards={ledgerRows} modes={modes} />
      </ArtistProfileSectionShell>
    );
  }

  return (
    <ArtistProfileSectionShell
      sectionId='feature-grid'
      sectionVariant='4-ledger'
      sectionOwner='apps/web/components/marketing/artist-profile/ArtistProfileOutcomesCarousel.tsx'
      className='ap-outcomes'
      penContractId={MARKETING_PEN_CONTRACT_IDS.section.featureGrid}
    >
      <div className='mx-auto max-w-public-content'>
        <ArtistProfileSectionHeader
          align='left'
          headline={outcomes.headline}
          body={outcomes.body}
          className='max-w-3xl'
          bodyClassName='max-w-xl'
        />

        <div
          data-testid='artist-profile-outcomes-scroller'
          className='hidden'
          aria-hidden='true'
        />
        <OutcomeList className='ap-outcomes__ledger mt-10 border-t border-subtle'>
          {ledgerRows.map(outcome => (
            <li
              key={outcome.id}
              data-testid='artist-profile-outcome-card'
              className='ap-outcomes__row grid border-b border-subtle py-5 sm:py-6'
            >
              <h3 className='ap-outcomes__title text-xl font-semibold text-primary-token sm:text-2xl'>
                {outcome.title}
              </h3>
              <p className='ap-outcomes__description text-app leading-relaxed text-secondary-token'>
                {outcome.description}
              </p>
            </li>
          ))}
        </OutcomeList>
      </div>
    </ArtistProfileSectionShell>
  );
}

// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.test.tsx
// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.certificate.test.tsx
import { Button, Input } from '@jovie/ui';
import { HOMEPAGE_ROUND2_COPY } from '@/data/homepageRound2Copy';
import {
  CLAIM_PROFILE_STARTER_PROMPT,
  getClaimProfileIntent,
} from '@/data/marketingCtaIntents';
import { HomepageRound2Headline } from './HomepageRound2Headline';
import { HomepageRound2SectionShell } from './HomepageRound2SectionShell';

const copy = HOMEPAGE_ROUND2_COPY.claim;

export function HomepageRound2ClaimSection() {
  const headingId = `homepage-round2-${copy.id}-heading`;
  const intent = getClaimProfileIntent();

  return (
    <HomepageRound2SectionShell
      align='center'
      rhythm='claim'
      anchorId={copy.id}
    >
      <div
        className='homepage-r2-claim'
        data-testid='homepage-round2-claim-block'
      >
        <hr aria-hidden className='homepage-r2-claim__rule' />
        <HomepageRound2Headline id={headingId} text={copy.headline} />
        <form
          action={intent.href}
          className='homepage-r2-claim__form'
          data-testid='homepage-round2-claim-entry'
          method='get'
        >
          <Input
            type='hidden'
            name='starter_prompt'
            value={CLAIM_PROFILE_STARTER_PROMPT}
          />
          <label className='sr-only' htmlFor='homepage-round2-claim-handle'>
            {copy.handleLabel}
          </label>
          <div className='homepage-r2-claim__pill'>
            <span aria-hidden className='homepage-r2-claim__prefix'>
              jov.ie/
            </span>
            <Input
              autoComplete='off'
              id='homepage-round2-claim-handle'
              maxLength={30}
              name='handle'
              pattern={'[A-Za-z0-9._\\-]{3,30}'}
              placeholder={copy.handlePlaceholder}
              spellCheck={false}
              type='text'
            />
            <Button type='submit' data-testid='homepage-round2-claim-cta'>
              {intent.label}
            </Button>
          </div>
        </form>
      </div>
    </HomepageRound2SectionShell>
  );
}

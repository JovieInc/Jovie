// @coverage-via apps/web/tests/unit/home/homepage-contract.test.tsx
import { Button, Input } from '@jovie/ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';
import { WaitlistRoleForm } from '@/components/features/waitlist/WaitlistRoleForm';
import {
  HOMEPAGE_EDITORIAL_COPY,
  HOMEPAGE_HEADLINE_BREAKS,
  HOMEPAGE_INVITE_ANCHOR,
} from '@/data/homepageEditorialCopy';
import {
  isHomepageStartCtaEnabled,
  resolveHomepageHeroPrimaryAction,
} from '@/data/homepageStartCta';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import {
  CLAIM_PROFILE_STARTER_PROMPT,
  getClaimProfileIntent,
} from '@/data/marketingCtaIntents';
import { getMarketingExportImage } from '@/lib/screenshots/registry';
import { RealCapture } from './v3/RealCapture';
import './v3/stage.css';
import './v3/product-ui.css';
import './v3/phone.css';
import './v3/chapters.css';
import './v3/form.css';
import './v3/responsive.css';
import './v3/cinema.css';

const OWNER = 'apps/web/components/homepage/HomepageEditorial.tsx';
const COPY = HOMEPAGE_EDITORIAL_COPY;
/** The three chapters the homepage can render after the hero. */
export type HomepageChapterId = 'feature-split' | 'product-gallery' | 'cta';

export interface HomepageChapter {
  readonly id: HomepageChapterId;
  readonly number: string;
  readonly label: string;
  readonly anchor: string;
}

const CHAPTER_DEFAULT_ORDER: readonly HomepageChapterId[] = [
  'feature-split',
  'product-gallery',
  'cta',
];

function chapterLabel(id: HomepageChapterId): string {
  if (id === 'feature-split') return COPY.chapters[0];
  if (id === 'product-gallery') return COPY.chapters[1];
  // The close is `claim` while public signup is open.
  return isHomepageStartCtaEnabled() ? COPY.claim.chapter : COPY.chapters[2];
}

/**
 * Chapter numbers and index entries in the order the page renders them, so
 * the index never promises an order the page breaks (the published record
 * picks the order, not this file).
 */
export function homepageChapters(
  order: readonly HomepageChapterId[] = CHAPTER_DEFAULT_ORDER
): readonly HomepageChapter[] {
  return order.map((id, index) => ({
    id,
    number: `0${index + 1}`,
    label: chapterLabel(id),
    anchor: id === 'cta' ? HOMEPAGE_INVITE_ANCHOR : id,
  }));
}

const DEFAULT_CHAPTERS = homepageChapters();

function defaultNumber(id: HomepageChapterId): string {
  return DEFAULT_CHAPTERS.find(chapter => chapter.id === id)?.number ?? '01';
}

type HeroCopy = {
  readonly [K in keyof typeof HOMEPAGE_EDITORIAL_COPY.hero]: string;
};

/** The design's line breaks for a default headline; others wrap naturally. */
function lines(text: string): ReactNode {
  const parts = HOMEPAGE_HEADLINE_BREAKS[text] ?? [text];
  return parts.map((line, index) => (
    <Fragment key={line}>
      <span className='hv3-line'>{line}</span>
      {index < parts.length - 1 ? ' ' : null}
    </Fragment>
  ));
}

function ChapterRule({
  index,
  label,
}: Readonly<{ index: string; label: string }>) {
  return (
    <div className='hv3-rule'>
      <span className='hv3-mono' data-eyebrow>
        {`${index} · ${label}`}
      </span>
    </div>
  );
}

/**
 * Hero: the locked line beside the lede and actions, then Jovie for Mac shot
 * straight on, its release page lifted out of the window, standing in one
 * key light from above. No rings or glow blobs: hairline light, edge and shadow only.
 */
export function HomepageStoryHero({
  copy = HOMEPAGE_EDITORIAL_COPY.hero,
  headingId = 'home-hero-heading',
  chapters = DEFAULT_CHAPTERS,
}: Readonly<{
  copy?: HeroCopy;
  headingId?: string;
  chapters?: readonly HomepageChapter[];
}>) {
  const primary = resolveHomepageHeroPrimaryAction(copy);
  const phoneProfile = getMarketingExportImage('public-profile-mobile');
  return (
    <section
      data-pen-section='hero'
      data-testid='marketing-section-hero'
      data-marketing-variant='left-none'
      data-accent='ion'
      data-marketing-owner={OWNER}
      aria-labelledby={headingId}
      className='hv3 hv3-hero marketing-hero-dock'
    >
      <div className='hv3-hero__copy'>
        <h1
          id={headingId}
          className='hv3-display marketing-hero-headline text-balance'
        >
          {lines(HOMEPAGE_EDITORIAL_COPY.hero.headline)}
        </h1>
        <div className='hv3-hero__side'>
          <p className='hv3-lede marketing-hero-subtitle'>{copy.subhead}</p>
          <div className='hv3-ctas'>
            <Link
              href={primary.href}
              prefetch={false}
              className='hv3-btn hv3-btn--primary'
              data-testid='homepage-primary-cta'
              data-primary-action='true'
            >
              {primary.label}
            </Link>
            <Link
              href={copy.secondaryHref}
              prefetch={false}
              className='hv3-btn hv3-btn--ghost'
              data-testid='homepage-hero-live-profile'
            >
              {copy.secondaryAction}
              <ArrowRight className='size-4' aria-hidden />
            </Link>
          </div>
          {primary.showInviteNote ? (
            <p className='hv3-mono hv3-hero__note'>{COPY.hero.note}</p>
          ) : null}
        </div>
      </div>
      {/* Product mockups under the 3D camera: their boxes overlap by projection,
          not by layout, so the DOM layout detectors skip them. */}
      <div
        className='hv3-stage hv3-stage--hero'
        data-dom-certification='ignore'
      >
        {/* The key light: one Ion wedge from above the frame, falling onto the
            selected release. The window stands in it; it shows only as haze
            above the window and as spill below it. */}
        <div aria-hidden className='hv3-keylight' />
        <div className='hv3-rig hv3-rig--hero'>
          <span
            className='sr-only hidden md:block'
            role='img'
            aria-label={COPY.hero.windowLabel}
          />
          <span
            className='sr-only md:hidden'
            role='img'
            aria-label={phoneProfile.alt}
          />
          <div className='hv3-window hv3-edge'>
            <picture className='absolute inset-0'>
              <source
                media='(max-width: 47.9375rem)'
                srcSet={phoneProfile.publicUrl}
              />
              <RealCapture
                capture='releases'
                decorative
                priority
                sizes='(min-width: 1024px) 70vw, 100vw'
              />
            </picture>
            <div className='hv3-sheen' />
          </div>
          {/* What a listener gets from the selected row: its release page,
              on the third column, down to its first listen rows. */}
          <div
            aria-hidden
            className='hv3-lift hv3-lift--page hv3-edge'
            data-hv3-parallax
          >
            <div className='hv3-phone hv3-phone--hero'>
              <RealCapture capture='releasePage' decorative priority />
            </div>
          </div>
        </div>
      </div>
      <nav className='hv3-index' aria-label={COPY.chaptersLabel}>
        {chapters.map(chapter => (
          <a key={chapter.id} href={`#${chapter.anchor}`} className='hv3-mono'>
            <b>{chapter.number}</b>
            {chapter.label}
          </a>
        ))}
      </nav>
    </section>
  );
}

interface ChapterCopy {
  readonly headline: string;
  readonly body: string;
}

/** Profile: the featured artist's profile, with what it does in three rows. */
export function HomepageProfileChapter({
  copy = HOMEPAGE_EDITORIAL_COPY.profile,
  number = defaultNumber('feature-split'),
}: Readonly<{ copy?: ChapterCopy; number?: string }>) {
  const media = COPY.profile;
  return (
    <section
      id='feature-split'
      data-pen-section='profile'
      data-testid='marketing-section-feature-split'
      data-marketing-variant='phone-right'
      data-marketing-owner={OWNER}
      data-pen-contract={MARKETING_PEN_CONTRACT_IDS.section.featureSplit}
      className='hv3 hv3-chapter hv3-profile'
    >
      <ChapterRule index={number} label={chapterLabel('feature-split')} />
      <div className='hv3-split'>
        <div className='hv3-reveal'>
          <h2 className='hv3-statement text-balance'>{lines(copy.headline)}</h2>
          <p className='hv3-body'>{copy.body}</p>
          <dl className='hv3-rows'>
            {media.rows.map(row => (
              <div key={row.label}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div
          className='hv3-stage hv3-stage--profile'
          data-dom-certification='ignore'
        >
          <div className='hv3-bounce' />
          <div className='hv3-rig hv3-rig--profile'>
            <div className='hv3-phone hv3-edge'>
              <RealCapture capture='profile' />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Releases: the catalog row and the release page it becomes. */
export function HomepageReleasesChapter({
  copy = HOMEPAGE_EDITORIAL_COPY.releases,
  number = defaultNumber('product-gallery'),
}: Readonly<{ copy?: ChapterCopy; number?: string }>) {
  const media = COPY.releases;
  const captions = media.captions;
  return (
    <section
      id='product-gallery'
      data-pen-section='releases'
      data-testid='marketing-section-product-gallery'
      data-marketing-variant='release-rail'
      data-marketing-owner={OWNER}
      data-pen-contract={
        MARKETING_PEN_CONTRACT_IDS.section.productGalleryReleaseRail
      }
      className='hv3 hv3-chapter hv3-releases'
    >
      <ChapterRule index={number} label={chapterLabel('product-gallery')} />
      <div className='hv3-centered hv3-reveal'>
        <h2 className='hv3-statement text-balance'>{lines(copy.headline)}</h2>
        <p className='hv3-lede hv3-lede--center'>{copy.body}</p>
      </div>
      <div
        className='hv3-stage hv3-stage--releases hv3-frame'
        data-dom-certification='ignore'
      >
        <div className='hv3-bounce' />
        <div className='hv3-rig hv3-rig--releases'>
          <div
            className='hv3-plate hv3-edge'
            role='img'
            aria-label={media.catalogLabel}
          >
            <RealCapture
              capture='releases'
              decorative
              sizes='(min-width: 1024px) 60vw, 100vw'
            />
          </div>
          <div
            className='hv3-phone hv3-phone--release hv3-edge'
            role='img'
            aria-label={media.releasePageLabel}
          >
            <RealCapture capture='releasePage' decorative />
          </div>
        </div>
      </div>
      <div className='hv3-captions hv3-reveal'>
        <div>
          <h3 className='text-balance'>{captions.page.title}</h3>
          <p>{captions.page.body}</p>
        </div>
        <div>
          <h3 className='text-balance'>{captions.services.title}</h3>
          <p>{captions.services.body}</p>
        </div>
        <div>
          <h3 className='text-balance'>{captions.catalog.title}</h3>
          <p>{captions.catalog.body}</p>
        </div>
      </div>
    </section>
  );
}

/**
 * Claim: the page's one conversion while public signup is open, the shared
 * claim-profile intent into `/start`. Code-owned copy (see `COPY.claim`).
 */
function ClaimCloseBody({ number }: Readonly<{ number: string }>) {
  const claim = COPY.claim;
  const intent = getClaimProfileIntent();
  return (
    <>
      <ChapterRule index={number} label={claim.chapter} />
      <div className='hv3-invite__inner'>
        <h2 className='hv3-statement text-balance'>{lines(claim.headline)}</h2>
        <p className='hv3-lede hv3-lede--center'>{claim.subhead}</p>
        <div className='hv3-form'>
          {/*
            Native GET: valid handles keep handle=. Display names fail the
            pattern (reject) so handle=Taylor+Swift never lands. /start also
            rewrites any poisoned claim+display-name URL to a Spotify search
            prior (JOV-10127 entry hygiene).
          */}
          <form
            method='get'
            action={intent.href}
            data-testid='homepage-claim-entry'
            className='hv3-claim'
          >
            <Input
              type='hidden'
              name='starter_prompt'
              value={CLAIM_PROFILE_STARTER_PROMPT}
            />
            <label
              className='hv3-claim__label'
              htmlFor='homepage-claim-entry-handle'
            >
              {claim.handleLabel}
            </label>
            <span className='hv3-claim__prefix' aria-hidden>
              jov.ie/
            </span>
            <Input
              id='homepage-claim-entry-handle'
              name='handle'
              type='text'
              autoComplete='off'
              spellCheck={false}
              maxLength={30}
              placeholder={claim.handlePlaceholder}
              aria-label={claim.handleLabel}
              // Escape hyphen for HTML pattern unicodeSets(v) mode — unescaped
              // `-` fails compilation and browsers drop the constraint (Seer).
              // Use a JS expression: JSX string attributes keep `\\` as two
              // literal backslashes, which then fails under `v` as well.
              pattern={'[A-Za-z0-9._\\-]{3,30}'}
            />
            <Button type='submit' data-testid='homepage-close-cta'>
              {intent.label}
            </Button>
          </form>
        </div>
        <Steps steps={claim.steps} />
      </div>
    </>
  );
}

function Steps({
  steps,
}: Readonly<{
  steps: readonly { readonly title: string; readonly body: string }[];
}>) {
  return (
    <ol className='hv3-steps hv3-reveal'>
      {steps.map((step, index) => (
        <li key={step.title}>
          <span className='hv3-mono'>{`0${index + 1}`}</span>
          <b>{step.title}</b>
          <span>{step.body}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The close. Public signup open: the claim close. Only while the
 * `PUBLIC_SIGNUP_CLOSED` kill switch is on: the role waitlist form, whose
 * headline and subhead the `cta` record slots fill.
 */
export function HomepageInviteClose({
  copy = HOMEPAGE_EDITORIAL_COPY.invite,
  number = defaultNumber('cta'),
}: Readonly<{
  copy?: { readonly headline: string; readonly subhead: string };
  number?: string;
}>) {
  const invite = COPY.invite;
  return (
    <section
      id={HOMEPAGE_INVITE_ANCHOR}
      data-pen-section='invite'
      data-testid='marketing-section-cta'
      data-marketing-variant='final-single-claim'
      data-marketing-owner={OWNER}
      data-pen-contract={MARKETING_PEN_CONTRACT_IDS.section.cta}
      className='hv3 hv3-chapter hv3-invite'
    >
      {isHomepageStartCtaEnabled() ? (
        <ClaimCloseBody number={number} />
      ) : (
        <>
          <ChapterRule index={number} label={COPY.chapters[2]} />
          <div className='hv3-invite__inner'>
            <h2 className='hv3-statement text-balance'>
              {lines(copy.headline)}
            </h2>
            <p className='hv3-lede hv3-lede--center'>{copy.subhead}</p>
            <div className='hv3-form'>
              <WaitlistRoleForm
                presentation='chips'
                align='center'
                headingLevel={2}
                title={copy.headline}
                roleLabel={invite.roleLabel}
                submitLabel={invite.action}
              />
            </div>
            <Steps steps={invite.steps} />
          </div>
        </>
      )}
    </section>
  );
}

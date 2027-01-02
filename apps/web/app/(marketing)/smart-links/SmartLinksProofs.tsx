import type { ReactNode } from 'react';
import { DspServiceIconUse } from '@/components/atoms/DspServiceIcon';
import { DspServiceIconSprite } from '@/components/marketing/DspServiceIconSprite';
import { MobileWebScreen } from '@/components/marketing/device/DeviceScreen';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import { SMART_LINKS_PAGE_COPY } from '@/data/marketing/smartLinksPageCopy';
import { SmartLinksReleaseScreen } from './SmartLinksReleaseScreen';
import {
  SMART_LINKS_CATALOG,
  SMART_LINKS_FIRST_LINK,
  SMART_LINKS_LATER_LINK,
  SMART_LINKS_UPCOMING,
  type SmartLinksCatalogRelease,
  serviceName,
} from './smartLinksDemoReleases';
import '@/components/marketing/MarketingFeatureLayout.css';
import './SmartLinksSections.css';

const LABELS = SMART_LINKS_PAGE_COPY.labels;
/** The service the remembered-choice proof follows. */
const REMEMBERED = {
  id: 'apple_music',
  label: serviceName('apple_music'),
} as const;
/**
 * Spotify is where the catalog comes from. For releases with several songs,
 * Apple Music and Deezer are the services Jovie finds by itself (Tim,
 * 2026-12-24), so every row shows only those.
 */
const CATALOG_SERVICES = ['spotify', 'apple_music', 'deezer'] as const;

/** The address a proof route starts from, as a quiet chip. */
function ProofChip({
  icon,
  children,
}: Readonly<{ icon?: ReactNode; children: ReactNode }>) {
  return (
    <span
      className='smart-links-route-chip text-secondary-token'
      data-icon={icon ? undefined : 'link'}
    >
      {icon}
      <span className='truncate'>{children}</span>
    </span>
  );
}

/** One thin line between two parts of a proof route. */
function ProofLine({ active = false }: Readonly<{ active?: boolean }>) {
  return (
    <span
      aria-hidden='true'
      className='smart-links-route-line'
      data-active={active ? 'true' : undefined}
    />
  );
}

/** A proof route: a row from 1024px, a column below it. */
function ProofPath({
  className,
  children,
}: Readonly<{ className?: string; children: ReactNode }>) {
  return (
    <div
      className={
        className
          ? `smart-links-route-path ${className}`
          : 'smart-links-route-path'
      }
    >
      {children}
    </div>
  );
}

function ReleasePhone({
  release,
  phase,
  serviceId,
}: Readonly<{
  release: SmartLinksCatalogRelease;
  phase: 'countdown' | 'out';
  serviceId?: 'spotify' | 'apple_music';
}>) {
  return (
    <div className='smart-links-phone-window'>
      <MobileWebScreen>
        <SmartLinksReleaseScreen
          title={release.title}
          art={release.art}
          phase={phase}
          serviceId={serviceId}
        />
      </MobileWebScreen>
    </div>
  );
}

/** One release, opened in the fan's app. */
function OpenedInApp({
  release,
}: Readonly<{ release: SmartLinksCatalogRelease }>) {
  return (
    <div className='smart-links-opened'>
      <span className='smart-links-opened__cover'>
        <ImageryStage
          src={release.art}
          alt=''
          width={56}
          height={56}
          unoptimized
        />
      </span>
      <span className='min-w-0'>
        <span className='block truncate text-sm font-medium text-primary-token'>
          {release.title}
        </span>
        <span className='smart-links-opened__app'>
          <DspServiceIconUse provider={REMEMBERED.id} className='size-3.5' />
          {LABELS.openedIn(REMEMBERED.label)}
        </span>
      </span>
    </div>
  );
}

/** One row of the release library: cover, title, apps, its own link. */
function CatalogRow({
  release,
}: Readonly<{ release: SmartLinksCatalogRelease }>) {
  return (
    <div className='smart-links-catalog-row'>
      <span className='smart-links-catalog-row__cover'>
        <ImageryStage
          src={release.art}
          alt=''
          width={40}
          height={40}
          unoptimized
        />
      </span>
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-sm font-medium text-primary-token'>
          {release.title}
        </span>
        <span className='block text-xs text-secondary-token'>
          {release.details}
        </span>
      </span>
      <span className='smart-links-catalog-row__services'>
        {CATALOG_SERVICES.map(service => (
          <DspServiceIconUse
            key={service}
            provider={service}
            className='size-4 shrink-0'
          />
        ))}
      </span>
      <span className='smart-links-catalog-row__address text-secondary-token'>
        {release.address}
      </span>
    </div>
  );
}

/** Release day, before it is out: the countdown under the cover. */
export function SmartLinksCoverShownProof() {
  return <ReleasePhone release={SMART_LINKS_UPCOMING} phase='countdown' />;
}

/** Release day, once it is out: Listen in the listener's app. */
export function SmartLinksOutProof() {
  return <ReleasePhone release={SMART_LINKS_UPCOMING} phase='out' />;
}

/** The first link asks once; later links open in the app it remembers. */
export function SmartLinksRemembersProof() {
  return (
    <div className='smart-links-remembers'>
      <div className='smart-links-remembers__row'>
        <p className='smart-links-remembers__label text-secondary-token'>
          {LABELS.firstLink}
        </p>
        <ProofPath>
          <ProofChip>{SMART_LINKS_FIRST_LINK.address}</ProofChip>
          <ProofLine />
          <div className='smart-links-remembers__phone'>
            <ReleasePhone
              release={SMART_LINKS_FIRST_LINK}
              phase='out'
              serviceId={REMEMBERED.id}
            />
          </div>
          <ProofLine />
          <OpenedInApp release={SMART_LINKS_FIRST_LINK} />
        </ProofPath>
      </div>
      <div className='smart-links-remembers__row'>
        <p className='smart-links-remembers__label text-secondary-token'>
          {LABELS.laterLinks}
        </p>
        <ProofPath>
          <ProofChip>{SMART_LINKS_LATER_LINK.address}</ProofChip>
          <ProofLine active />
          <OpenedInApp release={SMART_LINKS_LATER_LINK} />
        </ProofPath>
      </div>
    </div>
  );
}

/** Every release in the library, each with its apps and its own link. */
export function SmartLinksEveryReleaseProof() {
  return (
    <ProofPath className='smart-links-catalog'>
      <ProofChip
        icon={
          <DspServiceIconUse provider='spotify' className='size-4 shrink-0' />
        }
      >
        {SMART_LINKS_PAGE_COPY.demoArtistName}
        <span className='ml-2 text-secondary-token'>{LABELS.connected}</span>
      </ProofChip>
      <ProofLine />
      <ul className='smart-links-route-rows' aria-label={LABELS.catalogList}>
        {SMART_LINKS_CATALOG.map(release => (
          <li key={release.address}>
            <CatalogRow release={release} />
          </li>
        ))}
      </ul>
    </ProofPath>
  );
}

/** The phone a release shows on the sign-up drawer (drafts only). */
export function SmartLinksSignUpProof() {
  return (
    <div className='flex justify-center'>
      <ReleasePhone release={SMART_LINKS_UPCOMING} phase='countdown' />
    </div>
  );
}

const PROOFS = [
  { id: 'smart-links-cover-shown', proof: <SmartLinksCoverShownProof /> },
  { id: 'smart-links-out', proof: <SmartLinksOutProof /> },
  { id: 'smart-links-remembers', proof: <SmartLinksRemembersProof /> },
  { id: 'smart-links-every-release', proof: <SmartLinksEveryReleaseProof /> },
] as const;

/**
 * The /smart-links section proofs at their page width, for the product
 * shots that show them on the page (lib/screenshots/product-shots.ts).
 */
export function SmartLinksProofSurface() {
  return (
    <main className='marketing-feature-layout min-h-svh bg-base text-primary-token'>
      <DspServiceIconSprite providers={[...CATALOG_SERVICES]} />
      {PROOFS.map(({ id, proof }) => (
        <section
          key={id}
          className='marketing-feature-section'
          data-accent='ion'
        >
          <div className='public-container'>
            <div className='smart-links-proof' data-testid={id}>
              {proof}
            </div>
          </div>
        </section>
      ))}
    </main>
  );
}

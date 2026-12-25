import {
  ArtworkFrame,
  getArtworkRadiusClassName,
} from '@/components/atoms/ArtworkFrame';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import {
  StatusCell,
  type StatusCellTone,
} from '@/components/organisms/table/cells/StatusCell';
import {
  TableBody,
  TableRoot,
} from '@/components/organisms/table/molecules/SemanticTable';
import {
  HOMEPAGE_HERO_OPEN_RELEASE,
  HOMEPAGE_HERO_PRODUCT,
  HOMEPAGE_HERO_RELEASES,
  type HomepageHeroReleaseStatus,
} from '@/data/homepageHeroProduct';
import './hero-product.css';

const UI = HOMEPAGE_HERO_PRODUCT;
const OPEN = HOMEPAGE_HERO_OPEN_RELEASE;

const TONE: Record<HomepageHeroReleaseStatus, StatusCellTone> = {
  live: 'neutral',
  scheduled: 'info',
};

/** One cover, at the pixel size it paints, so each file stays small. */
function Cover({
  src,
  size,
  sizes,
}: Readonly<{ src: string; size: number; sizes?: string }>) {
  return (
    <ArtworkFrame size={size} className='hv3-hp-cover'>
      <ImageryStage
        src={src}
        alt=''
        width={size}
        height={size}
        sizes={sizes ?? `${size}px`}
        className={`size-full object-cover ${getArtworkRadiusClassName(size)}`}
      />
    </ArtworkFrame>
  );
}

/**
 * The computer: the Work table in the app, its first release open in the
 * panel beside it. Rendered from the product's own status cell and artwork
 * frame with the demo artist's catalog, on the server, with no client code.
 */
export function HeroWorkspace() {
  return (
    <div className='hv3-hp-app' data-hero-product='workspace'>
      <div className='hv3-hp-side'>
        <b>{UI.artist.name}</b>
        <ul>
          {UI.nav.map(item => (
            <li key={item} data-active={item === UI.activeNav || undefined}>
              {item}
            </li>
          ))}
        </ul>
      </div>
      <div className='hv3-hp-work'>
        <p className='hv3-hp-work__title'>{UI.workTitle}</p>
        <TableRoot className='hv3-hp-table'>
          <TableBody>
            {HOMEPAGE_HERO_RELEASES.map(release => (
              <tr
                key={release.title}
                className={
                  release.title === OPEN.title
                    ? 'hv3-hp-row hv3-hp-row--open'
                    : 'hv3-hp-row'
                }
              >
                <td className='hv3-hp-row__title'>
                  <Cover src={release.src} size={32} />
                  <span>{release.title}</span>
                </td>
                <td className='hv3-hp-row__kind'>{release.kind}</td>
                <td className='hv3-hp-row__status'>
                  <StatusCell tone={TONE[release.status]}>
                    {UI.status[release.status]}
                  </StatusCell>
                </td>
                <td className='hv3-hp-row__date'>{release.date}</td>
              </tr>
            ))}
          </TableBody>
        </TableRoot>
      </div>
      <aside className='hv3-hp-panel' data-hero-product='release-panel'>
        <Cover src={OPEN.src} size={208} sizes='13rem' />
        <p className='hv3-hp-panel__title'>{OPEN.title}</p>
        <p className='hv3-hp-panel__sub'>{UI.panel.subtitle}</p>
        <dl className='hv3-hp-panel__rows'>
          {UI.panel.rows.flatMap(({ label, value }) => [
            <dt key={`${label}-label`}>{label}</dt>,
            <dd key={`${label}-value`}>{value}</dd>,
          ])}
        </dl>
      </aside>
    </div>
  );
}

/**
 * The phone: the demo creator's public page, never a shrunk desktop. Only
 * live releases list, newest first, as the public page lists them. The hero
 * shows it on phones; the profile chapter shows it on every width.
 */
export function HeroArtistPage({
  headerSizes = '(max-width: 47.9375rem) 80vw, 1px',
}: Readonly<{
  /** The header art's rendered width; the hero shows it on phones only. */
  headerSizes?: string;
}>) {
  const releases = HOMEPAGE_HERO_RELEASES.filter(
    release => release.status === 'live'
  ).slice(0, UI.page.releaseCount);
  return (
    <div className='hv3-hp-page' data-hero-product='artist-page'>
      <div className='hv3-hp-page__header'>
        <ImageryStage
          src={UI.artist.headerSrc}
          alt=''
          fill
          sizes={headerSizes}
          className='hv3-hp-page__art object-cover'
        />
      </div>
      <div className='hv3-hp-page__body'>
        <p className='hv3-hp-page__name'>{UI.artist.name}</p>
        <ul className='hv3-hp-page__tabs'>
          {UI.page.tabs.map(tab => (
            <li key={tab} data-active={tab === UI.page.activeTab || undefined}>
              {tab}
            </li>
          ))}
        </ul>
        <ul className='hv3-hp-page__list'>
          {releases.map(release => (
            <li key={release.title}>
              <Cover src={release.src} size={44} />
              <span>
                <b>{release.title}</b>
                <span>{release.kind}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

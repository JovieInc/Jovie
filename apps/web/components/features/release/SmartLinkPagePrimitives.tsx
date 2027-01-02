import Image from 'next/image';
import Link from 'next/link';
import {
  ARTWORK_FIT_CLASSNAME,
  ArtworkFrame,
} from '@/components/atoms/ArtworkFrame';
import { Icon } from '@/components/atoms/Icon';
import { APP_ROUTES } from '@/constants/routes';
import { viaJovieHref } from '@/lib/growth/loop-links';
import { cn } from '@/lib/utils';
import { buildSmartLinkReportHref } from './smart-link-report';

export { buildSmartLinkReportHref } from './smart-link-report';

interface SmartLinkAmbientGlowProps {
  readonly className?: string;
}

interface SmartLinkArtworkCardProps {
  readonly title: string;
  readonly artworkUrl: string | null;
  readonly className?: string;
}

interface SmartLinkArtistNameProps {
  readonly name: string;
  readonly handle: string | null;
  readonly className?: string;
}

interface SmartLinkPageFrameProps {
  readonly children: React.ReactNode;
  readonly glowClassName?: string;
  readonly mainId?: string;
  /** When true, vertically centers content instead of using fixed-height scrollable layout */
  readonly centered?: boolean;
}

export function SmartLinkAmbientGlow({
  className,
}: Readonly<SmartLinkAmbientGlowProps>) {
  return (
    <div className='pointer-events-none fixed inset-0'>
      <div
        className={cn(
          'bg-foreground/5 absolute left-1/2 top-1/3 -translate-x-1/2 -translate-y-1/2 rounded-full blur-[120px]',
          className
        )}
      />
    </div>
  );
}

export function SmartLinkArtworkCard({
  title,
  artworkUrl,
  className,
}: Readonly<SmartLinkArtworkCardProps>) {
  return (
    <ArtworkFrame
      size={272}
      className={cn('aspect-square w-full bg-on-media/5 shadow-2xl', className)}
    >
      {artworkUrl ? (
        <Image
          src={artworkUrl}
          alt={`${title} artwork`}
          fill
          className={ARTWORK_FIT_CLASSNAME}
          sizes='272px'
          priority
        />
      ) : (
        <div className='flex h-full w-full items-center justify-center'>
          <Icon
            name='AudioLines'
            className='text-muted-foreground h-16 w-16'
            aria-hidden='true'
          />
        </div>
      )}
    </ArtworkFrame>
  );
}

export function SmartLinkArtistName({
  name,
  handle,
  className,
}: Readonly<SmartLinkArtistNameProps>) {
  const sharedClassName = cn('text-muted-foreground mt-1', className);
  const linkClassName = cn(
    sharedClassName,
    'relative before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2'
  );

  if (!handle) {
    return <p className={sharedClassName}>{name}</p>;
  }

  return (
    <Link href={`/${handle}`} className={linkClassName}>
      {name}
    </Link>
  );
}

// 44px hit container (invisible) so small captions stay tappable.
// Tailwind's before: variant sets content to the empty --tw-content initial value.
const FOOTER_HIT_CLASSES =
  'relative before:absolute before:left-1/2 before:top-1/2 before:h-11 before:w-full before:min-w-11 before:-translate-x-1/2 before:-translate-y-1/2';
// Primary: the single brand line (14px medium).
const FOOTER_BRAND_CLASSES = `${FOOTER_HIT_CLASSES} smart-link-powered-by inline-flex items-center gap-2 text-sm font-medium text-(--color-smart-link-footer-text) transition-colors duration-subtle hover:text-(--color-smart-link-footer-text-hover) dark:text-muted-foreground dark:hover:text-foreground/90`;
// Secondary: utility links (12px caption, regular weight).
const FOOTER_UTILITY_CLASSES = `${FOOTER_HIT_CLASSES} inline-flex items-center text-xs font-normal text-muted-foreground transition-colors duration-subtle hover:text-(--color-smart-link-footer-text-hover) dark:text-muted-foreground dark:hover:text-foreground/90`;

export function SmartLinkPoweredByFooter({
  reportTarget,
  className,
  menuTrigger,
}: Readonly<{
  reportTarget?: string | null;
  className?: string;
  menuTrigger?: React.ReactNode;
}>) {
  const reportHref = buildSmartLinkReportHref(reportTarget);
  if (menuTrigger) {
    return (
      <footer className={cn('public-footer release-footer', className)}>
        {menuTrigger}
        <Link
          className='ml-auto inline-flex h-11 items-center focus-ring-themed'
          href={APP_ROUTES.LEGAL_PRIVACY}
        >
          Privacy
        </Link>
        <Link
          className='ml-5 inline-flex h-11 items-center focus-ring-themed md:hidden'
          href={reportHref}
        >
          Report
        </Link>
      </footer>
    );
  }
  return (
    // Spacing groups on the 4/8 grid: 40px of air above the footer, brand line
    // first, 8px, then quiet utility links 24px apart. No separators.
    <footer className={cn('shrink-0 px-5 pb-6 pt-10 text-center', className)}>
      <Link
        href={viaJovieHref('footer', APP_ROUTES.START)}
        className={FOOTER_BRAND_CLASSES}
      >
        <span>Powered by Jovie</span>
      </Link>
      <div className='mt-2 flex items-center justify-center gap-6'>
        <Link
          href={APP_ROUTES.LEGAL_PRIVACY}
          className={FOOTER_UTILITY_CLASSES}
        >
          Privacy
        </Link>
        <Link href={reportHref} className={FOOTER_UTILITY_CLASSES}>
          Report
        </Link>
      </div>
    </footer>
  );
}

export function SmartLinkPageFrame({
  children,
  glowClassName,
  mainId,
  centered = false,
}: Readonly<SmartLinkPageFrameProps>) {
  return (
    <div
      className={cn(
        'bg-base text-foreground',
        centered ? 'min-h-dvh' : 'h-dvh'
      )}
    >
      <SmartLinkAmbientGlow className={glowClassName} />

      <main
        id={mainId}
        className={cn(
          'relative z-10 flex flex-col items-center px-6',
          centered ? 'min-h-dvh' : 'h-full pt-10'
        )}
      >
        {centered && <div className='min-h-6 flex-1' />}
        <div
          className={cn(
            'w-full max-w-[17rem]',
            !centered && 'flex min-h-0 flex-1 flex-col'
          )}
        >
          {children}
        </div>
        {centered && <div className='min-h-6 flex-1' />}
        <SmartLinkPoweredByFooter />
      </main>
    </div>
  );
}

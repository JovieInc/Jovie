import Link from 'next/link';
import { Logo } from '@/components/atoms/Logo';
import { APP_NAME } from '@/constants/app';

/**
 * Temporary, homepage only (JOV-17949): the mark beside the name, as the
 * homepage showed it before every other page moved to the name alone. The
 * merge queue compares `/` with saved pictures that cannot be redrawn while
 * the visual check is paused. When it resumes, delete the `logo` prop in
 * `PublicPageShell.tsx`, then the HomepageHeaderLogo files and the
 * styles at the end of `MarketingHeader.css`.
 */
export function HomepageHeaderLogo() {
  return (
    <Link
      href='/'
      className='homepage-header-logo flex items-center rounded-md'
      aria-label={APP_NAME}
      data-testid='site-logo-link'
    >
      <span className='homepage-header-logo__mark'>
        <Logo
          size='sm'
          markSize='marketing'
          variant='icon'
          data-testid='site-logo'
        />
      </span>
      <span aria-hidden='true' className='homepage-header-logo__name'>
        {APP_NAME}
      </span>
    </Link>
  );
}

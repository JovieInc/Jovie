'use client';

import { IconButton } from '@jovie/ui';
import { MoreHorizontal } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { ShareLinkButton } from '@/components/features/share/ShareLinkButton';
import { getProfileUrl } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import type { ProfilePrimaryTab } from './contracts';
import styles from './HouseProfile.module.css';
import { BottomTabBar } from './nav/BottomTabBar';
import { ProfileIdentityHeader } from './ProfileIdentityHeader';
import { PublicProfileLayoutShell } from './templates/PublicProfileLayoutShell';
import { VirtualLabel } from './VirtualLabel';

interface HouseProfileProps {
  readonly handle: 'chloe' | 'jovie';
  readonly title: string;
  readonly image: string;
  readonly children: ReactNode;
  readonly about?: ReactNode;
  readonly socials?: readonly { id: string; platform: string; url: string }[];
}

export function HouseProfile({
  handle,
  title,
  image,
  children,
  about,
  socials,
}: HouseProfileProps) {
  const [tab, setTab] = useState<ProfilePrimaryTab>('profile');
  const company = handle === 'jovie';
  const name = company ? 'Jovie' : 'Chloe';
  const menuId = `${handle}-menu`;
  return (
    <PublicProfileLayoutShell
      artistName={name}
      heroImageUrl={image}
      heroImageError={false}
      isDesktopLayout={false}
      shouldRenderHeading={false}
      showCoverAccent={false}
      compactSurface={
        <div
          className={`${styles.surface} relative mx-auto flex h-dvh w-full max-w-md flex-col overflow-y-auto wrap-anywhere pb-10 pt-2 md:h-auto md:rounded-3xl md:shadow-(--profile-panel-shadow) [&>*]:shrink-0`}
          data-handle={handle}
        >
          <div className='flex justify-end'>
            <ShareLinkButton
              title={title}
              getUrl={() => getProfileUrl(handle)}
            />
            <IconButton
              variant='pearlQuiet'
              size='xl'
              ariaLabel='Menu'
              popoverTarget={menuId}
            >
              <MoreHorizontal className='size-5' aria-hidden='true' />
            </IconButton>
            <nav
              id={menuId}
              popover='auto'
              aria-label='More'
              className='m-auto rounded-2xl bg-surface-2 p-3 text-primary-token shadow-lg'
            >
              <a
                className='block p-3'
                href={company ? APP_ROUTES.SUPPORT : APP_ROUTES.JOVIE}
              >
                {company ? 'Support' : 'Jovie'}
              </a>
              <a className='block p-3' href={APP_ROUTES.ABOUT}>
                About
              </a>
            </nav>
          </div>
          <ProfileIdentityHeader
            publicPhone
            name={name}
            nameLabel={company ? undefined : <VirtualLabel />}
            handle={handle}
            profileHref={company ? APP_ROUTES.JOVIE : APP_ROUTES.CHLOE}
            portraitVariant={company ? 'company' : 'person'}
            imageUrl={image}
            imagePriority
            isVerified={company}
            primaryLink={
              company
                ? { href: APP_ROUTES.SIGNUP, label: 'Get Your Free Profile' }
                : { href: APP_ROUTES.SUPPORT, label: 'Get Help' }
            }
            socialLinks={socials}
            className='mb-7 mt-2 gap-1 [@media(max-height:680px)]:my-0 [@media(max-height:680px)]:gap-0'
          />
          {about && (
            <BottomTabBar
              activeTab={tab}
              onTabSelect={setTab}
              hasMusic={false}
              hasTourDates={false}
              className='mb-6'
            />
          )}
          {tab === 'about' ? about : children}
        </div>
      }
    />
  );
}

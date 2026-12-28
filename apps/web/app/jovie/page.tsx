import type { Metadata } from 'next';
import Image from 'next/image';
import { getProfileUrl } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import { HouseProfile } from '@/features/profile/HouseProfile';
import { HouseProfileRows } from '@/features/profile/HouseProfileRows';
import { VirtualLabel } from '@/features/profile/VirtualLabel';
import { routeDoor } from '@/lib/availability/doors';
import { requireDoor } from '@/lib/availability/server';
import { OFFER } from '@/lib/billing/offer/offer';
import { DEFAULT_SITE_CHROME } from '@/lib/content-records/site-chrome.defaults';

const title = 'Jovie';
const description =
  'A public profile for any creator. Easy to find, easy to reach.';
const image = '/apple-touch-icon.png';
const url = getProfileUrl('jovie');
const days = OFFER.trial.days;
const trial = days === 14 ? 'two weeks' : `${days} days`;
const socials = DEFAULT_SITE_CHROME.footer.columns
  .flatMap(column => column.links)
  .filter(link => link.id === 'instagram' || link.id === 'x')
  .map(({ id, href }) => ({ id, platform: id, url: href }));

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  keywords: ['Jovie', 'creator profile'],
  alternates: { canonical: url },
  openGraph: { title, description, url, images: [image] },
  twitter: { card: 'summary', title, description, images: [image] },
  robots: { index: true, follow: true },
};

export default async function JoviePage() {
  await requireDoor(routeDoor('/jovie'));
  return (
    <HouseProfile
      handle='jovie'
      title={title}
      image={image}
      socials={socials}
      about={
        <HouseProfileRows
          intro='Made by Jovie Technology Inc.'
          rows={[
            { topic: 'About', href: APP_ROUTES.ABOUT },
            { topic: 'Blog', href: APP_ROUTES.BLOG },
            { topic: 'Changelog', href: APP_ROUTES.CHANGELOG },
            { topic: 'Support', href: APP_ROUTES.SUPPORT },
          ]}
        />
      }
    >
      <HouseProfileRows
        intro={description}
        rows={[
          {
            topic: 'Smart links',
            description: 'One link, and each person opens their own music app',
            href: APP_ROUTES.SMART_LINKS,
          },
          {
            topic: 'Notifications',
            description: 'People leave an email, and you see how many join',
            href: APP_ROUTES.ARTIST_NOTIFICATIONS,
          },
          {
            topic: 'Get paid',
            description: 'People scan your code, pay, and land on your page',
            href: APP_ROUTES.PAY,
          },
          {
            topic: 'Pricing',
            description: `Free, with ${trial} of Pro to try`,
            href: APP_ROUTES.PRICING,
          },
        ]}
      >
        <li>
          <a
            href={APP_ROUTES.CHLOE}
            className='flex items-center gap-3 rounded-lg py-2 hover:underline'
          >
            <Image
              src='/images/chloe-portrait.png'
              alt=''
              width={36}
              height={36}
              className='rounded-full'
            />
            <span>
              Chloe <VirtualLabel />{' '}
              <span className='block text-sm text-secondary-token'>
                Support
              </span>
            </span>
          </a>
        </li>
      </HouseProfileRows>
    </HouseProfile>
  );
}

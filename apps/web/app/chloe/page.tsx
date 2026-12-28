import type { Metadata } from 'next';
import { getProfileUrl } from '@/constants/domains';
import { HouseProfile } from '@/features/profile/HouseProfile';
import { HouseProfileRows } from '@/features/profile/HouseProfileRows';
import { routeDoor } from '@/lib/availability/doors';
import { requireDoor } from '@/lib/availability/server';
import { requireClaim } from '@/lib/billing/offer/claims';

const title = "Chloe, Jovie's virtual support agent";
const description = "Jovie's virtual support agent. Not a real person.";
const image = '/images/chloe-portrait.png';
const url = getProfileUrl('chloe');

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  keywords: ['Jovie', 'virtual support agent'],
  alternates: { canonical: url },
  openGraph: { title, description, url, images: [image] },
  twitter: { card: 'summary', title, description, images: [image] },
  robots: { index: true, follow: true },
};

export default async function ChloePage() {
  await requireDoor(routeDoor('/chloe'));
  return (
    <HouseProfile handle='chloe' title={title} image={image}>
      <HouseProfileRows
        intro={
          <>
            Jovie&apos;s virtual support agent.
            <br />
            Not a real person.
          </>
        }
        rows={[
          {
            topic: 'Your profile',
            description: 'Wrong songs, missing links, a page that looks off',
          },
          {
            topic: 'Smart links',
            description: 'A link that opens the wrong place',
          },
          {
            topic: 'Billing',
            description: requireClaim('billing.refund_approval'),
          },
        ]}
      />
    </HouseProfile>
  );
}

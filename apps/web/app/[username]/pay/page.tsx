import { eq } from 'drizzle-orm';
import { notFound } from 'next/navigation';
import {
  extractVenmoUsername,
  findVenmoLink,
  isAllowedVenmoUrl,
} from '@/features/profile/utils/venmo';
import { PayView } from '@/features/profile/views/PayView';
import { ProfileIntentPage } from '@/features/profile/views/ProfileIntentPage';
import { db } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { getAppFlagValue } from '@/lib/flags/server';
import {
  createProfileIntentMetadata,
  loadProfileIntentContext,
  type ProfileIntentRouteProps,
} from '../_lib/profile-intent-route';

export const dynamic = 'force-dynamic';

export const generateMetadata = createProfileIntentMetadata('pay');

async function getStripeTipAvailability(profileId: string): Promise<boolean> {
  try {
    const [stripeConnectEnabled, rows] = await Promise.all([
      getAppFlagValue('STRIPE_CONNECT_ENABLED'),
      db
        .select({
          isPublic: creatorProfiles.isPublic,
          stripeAccountId: creatorProfiles.stripeAccountId,
          stripePayoutsEnabled: creatorProfiles.stripePayoutsEnabled,
        })
        .from(creatorProfiles)
        .where(eq(creatorProfiles.id, profileId))
        .limit(1),
    ]);
    const row = rows[0];
    return Boolean(
      stripeConnectEnabled &&
        row?.isPublic &&
        row.stripeAccountId &&
        row.stripePayoutsEnabled
    );
  } catch {
    return false;
  }
}

export default async function PayPage({ params }: ProfileIntentRouteProps) {
  const { username } = await params;
  const { artist, result } = await loadProfileIntentContext(username);
  const venmoLink = findVenmoLink(result.links);
  const hasValidVenmo = Boolean(venmoLink && isAllowedVenmoUrl(venmoLink));
  const stripeAvailable = await getStripeTipAvailability(artist.id);
  if (!hasValidVenmo && !stripeAvailable) {
    notFound();
  }

  return (
    <ProfileIntentPage
      mode='pay'
      artistName={artist.name}
      artistHandle={artist.handle}
    >
      <PayView
        profileId={artist.id}
        artistHandle={artist.handle}
        venmoLink={hasValidVenmo && venmoLink ? venmoLink : ''}
        venmoUsername={
          hasValidVenmo && venmoLink ? extractVenmoUsername(venmoLink) : null
        }
        surface='flat'
        initialStripeAvailable={stripeAvailable}
      />
    </ProfileIntentPage>
  );
}

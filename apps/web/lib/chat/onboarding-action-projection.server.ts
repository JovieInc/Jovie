import 'server-only';

import { and, eq } from 'drizzle-orm';
import { APP_ROUTES } from '@/constants/routes';
import { isSelfServiceOffer } from '@/lib/billing/offer-truth';
import { PRICING } from '@/lib/config/pricing';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { chatConversations } from '@/lib/db/schema/chat';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import type { OnboardingProfileDraft } from '@/lib/onboarding/profile-draft';
import {
  type OnboardingActionProjector,
  projectOnboardingAction,
  projectOnboardingNextStep,
} from './onboarding-actions';
import type { FallbackTurn } from './onboarding-script/engine';
import type { AccessDecision } from './tools/onboarding-access-eval';

export async function loadOnboardingActionProjector({
  conversationId,
  ownerId,
  signedIn,
  profileDraft,
  spotifyArtistId,
}: {
  readonly conversationId: string;
  readonly ownerId: string | null;
  readonly signedIn: boolean | null;
  readonly profileDraft: OnboardingProfileDraft;
  readonly spotifyArtistId: string | null;
}): Promise<OnboardingActionProjector> {
  const [owner] =
    ownerId && profileDraft.activeRole
      ? await db
          .select({
            id: creatorProfiles.id,
            spotifyId: creatorProfiles.spotifyId,
            plan: users.plan,
            isPro: users.isPro,
          })
          .from(chatConversations)
          .innerJoin(
            creatorProfiles,
            eq(creatorProfiles.id, chatConversations.creatorProfileId)
          )
          .innerJoin(users, eq(users.id, creatorProfiles.userId))
          .where(
            and(
              eq(chatConversations.id, conversationId),
              eq(chatConversations.userId, ownerId),
              eq(creatorProfiles.userId, ownerId),
              eq(creatorProfiles.isClaimed, true)
            )
          )
          .limit(1)
      : [];
  return (requested, decision, checkoutHref) => {
    const artistId =
      profileDraft.activeRole === 'artist' ? spotifyArtistId : null;
    const matchesOwner =
      owner &&
      (profileDraft.activeRole !== 'artist' ||
        (artistId && owner.spotifyId === artistId));
    const offerAvailable = Boolean(
      artistId &&
        decision.kind === 'instant_access' &&
        isSelfServiceOffer('pro') &&
        PRICING.pro.monthly.priceId
    );
    return projectOnboardingAction(
      {
        signedIn: signedIn,
        identity: matchesOwner
          ? { status: 'owned', subjectId: owner.id }
          : artistId
            ? { status: 'unclaimed', subjectId: artistId }
            : { status: 'unknown' },
        canClaim: false,
        canEdit: Boolean(matchesOwner),
        canPublish: false,
        offerAvailable:
          offerAvailable &&
          !owner?.isPro &&
          (owner?.plan == null || owner.plan === 'free'),
        access: decision.kind,
        routes: {
          sign_in: APP_ROUTES.SIGNIN,
          start_access: APP_ROUTES.SIGNUP,
          edit_profile: APP_ROUTES.DASHBOARD_PROFILE,
          upgrade: checkoutHref ?? APP_ROUTES.ONBOARDING_CHECKOUT,
        },
      },
      matchesOwner && (requested === 'start_access' || requested === 'sign_in')
        ? 'edit_profile'
        : requested
    );
  };
}

export function reconcileOnboardingScriptActions(
  turn: FallbackTurn,
  projectAction: OnboardingActionProjector | undefined
): FallbackTurn {
  const toolEvents: FallbackTurn['toolEvents'][number][] = [];
  let decision: AccessDecision | null = null;
  for (const event of turn.toolEvents) {
    if (event.toolName === 'proposeNextStep') {
      decision = event.output.decision as AccessDecision;
      const projectedAction = projectOnboardingNextStep(
        projectAction,
        decision
      );
      toolEvents.push({
        ...event,
        output: { ...event.output, projectedAction },
      });
    } else if (
      event.toolName !== 'proposeCheckout' ||
      (decision && projectAction?.('upgrade', decision))
    ) {
      toolEvents.push(event);
    }
  }
  return { ...turn, toolEvents };
}

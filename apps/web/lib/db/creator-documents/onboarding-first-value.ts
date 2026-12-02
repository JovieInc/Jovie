import 'server-only';

import { and, sql as drizzleSql, eq, isNull, lte, ne } from 'drizzle-orm';
import { effectiveIsAdmin } from '@/lib/admin/effective-admin';
import { getRetentionDays } from '@/lib/analytics/data-retention';
import { recordFunnelStep } from '@/lib/analytics/signup-funnel.server';
import { ownedConversationCondition } from '@/lib/chat/conversation-access';
import { db } from '@/lib/db';
import { serverAnalyticsEvents } from '@/lib/db/schema/analytics';
import { users } from '@/lib/db/schema/auth';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import { discogReleases } from '@/lib/db/schema/content';
import {
  creatorDocumentRevisions,
  creatorDocuments,
} from '@/lib/db/schema/creator-documents';
import { libraryRelationships } from '@/lib/db/schema/library-content-graph';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { captureError } from '@/lib/error-tracking';
import {
  ONBOARDING_FIRST_ACTION_MESSAGE_ID,
  ONBOARDING_FIRST_VALUE_DEFINITION,
} from '@/lib/onboarding/first-value';
import {
  onboardingMetricCohort,
  onboardingValueIdentity,
} from '@/lib/onboarding/first-value.server';

/**
 * Called only after an authenticated owner explicitly accepts the promotion
 * preview. Verify the durable source, first revision, actor, and earlier
 * handoff; neither a render nor a client-supplied source assertion is proof.
 * Retries can repair telemetry without duplicating this actor/profile's value.
 */
export async function recordOnboardingPrivateDraftValue(input: {
  readonly profileId: string;
  readonly userId: string;
  readonly documentId: string;
  readonly releaseId: string;
}): Promise<void> {
  try {
    if (getRetentionDays() < 7) return;
    const identity = onboardingValueIdentity(input.userId, input.profileId);
    const [proof] = await db
      .select({
        occurredAt: creatorDocumentRevisions.createdAt,
        readinessCohort: drizzleSql<string>`${serverAnalyticsEvents.properties}->>'cohort'`,
        email: users.email,
        accountClass: users.accountClass,
        isAdmin: effectiveIsAdmin,
      })
      .from(creatorDocuments)
      .innerJoin(
        creatorProfiles,
        eq(creatorProfiles.id, creatorDocuments.creatorProfileId)
      )
      .innerJoin(users, eq(users.id, input.userId))
      .innerJoin(
        serverAnalyticsEvents,
        eq(
          serverAnalyticsEvents.eventIdentity,
          `onboarding:first-action-ready:v1:${identity}`
        )
      )
      .innerJoin(
        creatorDocumentRevisions,
        eq(creatorDocumentRevisions.documentId, creatorDocuments.id)
      )
      .innerJoin(
        libraryRelationships,
        eq(
          libraryRelationships.subjectId,
          drizzleSql`${creatorDocuments.id}::text`
        )
      )
      .innerJoin(
        discogReleases,
        eq(
          libraryRelationships.objectId,
          drizzleSql`${discogReleases.id}::text`
        )
      )
      .innerJoin(
        chatConversations,
        eq(
          chatConversations.creatorProfileId,
          creatorDocuments.creatorProfileId
        )
      )
      .innerJoin(
        chatMessages,
        eq(chatMessages.conversationId, chatConversations.id)
      )
      .where(
        and(
          eq(creatorDocuments.id, input.documentId),
          eq(serverAnalyticsEvents.eventName, 'funnel_step'),
          eq(
            drizzleSql<string>`${serverAnalyticsEvents.properties}->>'step'`,
            'first_action_ready'
          ),
          eq(
            drizzleSql<string>`${serverAnalyticsEvents.properties}->>'value_definition'`,
            ONBOARDING_FIRST_VALUE_DEFINITION
          ),
          lte(
            serverAnalyticsEvents.occurredAt,
            creatorDocumentRevisions.createdAt
          ),
          lte(
            creatorProfiles.onboardingCompletedAt,
            serverAnalyticsEvents.occurredAt
          ),
          lte(
            creatorProfiles.onboardingCompletedAt,
            creatorDocumentRevisions.createdAt
          ),
          drizzleSql`${creatorDocumentRevisions.createdAt} <= ${creatorProfiles.onboardingCompletedAt} + interval '7 days'`,
          eq(creatorDocuments.creatorProfileId, input.profileId),
          eq(creatorDocumentRevisions.revision, 1),
          eq(
            creatorDocumentRevisions.revision,
            creatorDocuments.currentRevision
          ),
          eq(creatorDocuments.stage, 'private_draft'),
          eq(creatorDocumentRevisions.createdByUserId, input.userId),
          drizzleSql`length(trim(${creatorDocumentRevisions.plainText})) > 0`,
          eq(libraryRelationships.creatorProfileId, input.profileId),
          eq(libraryRelationships.subjectType, 'creator_document'),
          eq(libraryRelationships.objectType, 'release'),
          eq(libraryRelationships.kind, 'release_context'),
          eq(libraryRelationships.status, 'active'),
          drizzleSql`${libraryRelationships.evidence}->>'source' = 'creator_selected_work'`,
          eq(discogReleases.id, input.releaseId),
          eq(discogReleases.creatorProfileId, input.profileId),
          isNull(discogReleases.deletedAt),
          ne(discogReleases.status, 'draft'),
          eq(discogReleases.sourceType, 'ingested'),
          ownedConversationCondition({
            userId: input.userId,
            creatorProfileId: input.profileId,
            audience: 'customer',
          }),
          eq(chatMessages.clientMessageId, ONBOARDING_FIRST_ACTION_MESSAGE_ID),
          eq(chatMessages.role, 'assistant'),
          eq(chatMessages.assistantSource, 'script'),
          lte(chatMessages.createdAt, creatorDocumentRevisions.createdAt)
        )
      )
      .limit(1);
    if (!proof) return;

    const actorCohort = onboardingMetricCohort(proof);
    const cohort =
      proof.readinessCohort === 'synthetic' || actorCohort === 'synthetic'
        ? 'synthetic'
        : proof.readinessCohort === 'customer' && actorCohort === 'customer'
          ? 'customer'
          : 'unattributed';
    await recordFunnelStep(
      {
        funnel: 'artist_signup',
        step: 'first_value',
        surface: 'server',
        cohort,
      },
      {
        eventIdentity: `onboarding:first-value:v1:${identity}`,
        occurredAt: proof.occurredAt,
        firstValueDefinition: ONBOARDING_FIRST_VALUE_DEFINITION,
      }
    );
  } catch (error) {
    await captureError(
      'Source-backed onboarding value measurement failed',
      error,
      {
        route: '/api/library/documents',
      }
    );
  }
}

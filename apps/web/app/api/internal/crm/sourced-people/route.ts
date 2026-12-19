import { NextResponse } from 'next/server';
import { z } from 'zod';
import { type AccessPolicy, defineRoute } from '@/lib/api/route-pipeline';
import {
  SOURCED_PEOPLE_BATCH_LIMIT,
  type SourcedPersonInput,
  type SourcedPersonRejection,
} from '@/lib/contacts/sourcing';
import { upsertSourcedPeople } from '@/lib/contacts/sourcing.server';
import { verifyCronRequest } from '@/lib/cron/auth';

export const runtime = 'nodejs';

const ROUTE = '/api/internal/crm/sourced-people';

/**
 * Same caller family as the cron and internal routes: the existing cron
 * bearer plus a Jovie-owned host origin. No new secret.
 */
const cronAccess: AccessPolicy<null> = {
  name: 'cron-bearer',
  async authorize(request) {
    const authError = verifyCronRequest(request, {
      route: ROUTE,
      requireTrustedOrigin: true,
    });
    return authError
      ? { ok: false, status: authError.status, body: { error: 'unauthorized' } }
      : { ok: true, auth: null };
  },
};

const bodySchema = z.object({
  people: z.array(z.unknown()).min(1).max(SOURCED_PEOPLE_BATCH_LIMIT),
});

/**
 * Event-triggered import of sourced people into the CRM (JOV-17532).
 *
 * An importer calls this when an import event fires (never on a timer). Each
 * person goes through the shared write path, `upsertSourcedPeople`: the same
 * dedupe key and validation as the admin action. The response carries
 * aggregate counts only, never rows, and nothing about a person is logged.
 *
 * inserted: new people. merged: accepted people that landed on an existing
 * person, in the database or earlier in the batch. tagged: accepted people
 * whose purpose and source tags were applied. rejected: invalid inputs.
 */
export const POST = defineRoute(
  {
    route: ROUTE,
    access: cronAccess,
    body: {
      schema: bodySchema,
      redactParseErrors: true,
      invalidBody: () => ({
        error: `people must be 1-${SOURCED_PEOPLE_BATCH_LIMIT} sourced people`,
      }),
    },
    errorMessage: 'Failed to import sourced people',
  },
  async ({ body }) => {
    const result = await upsertSourcedPeople(
      body.people as SourcedPersonInput[]
    );
    const accepted = body.people.length - result.rejected.length;
    const rejectedByReason: Partial<Record<SourcedPersonRejection, number>> =
      {};
    for (const { reason } of result.rejected) {
      rejectedByReason[reason] = (rejectedByReason[reason] ?? 0) + 1;
    }
    return NextResponse.json({
      contract: 'crm-sourced-people-import/v1',
      inserted: result.created,
      merged: accepted - result.created,
      tagged: accepted,
      rejected: result.rejected.length,
      rejectedByReason,
    });
  }
);

import 'server-only';

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { leadPipelineSettings, leads } from '@/lib/db/schema/leads';
import { getOutboundClaimUrl } from '@/lib/outbound/claim-url';
import { DEFAULT_DM_TEMPLATE } from './constants';
import { filterEmail } from './email-filter';
import { existingRelationshipHold } from './existing-relationships';
import {
  ensureLeadClaimToken,
  persistLeadClaimToken,
} from './lead-claim-token';
import { detectRepresentation } from './management-filter';
import { pipelineLog, pipelineWarn } from './pipeline-logger';
import { releaseOnlyLead } from './release-priority';

export interface RouteLeadResult {
  route: 'email' | 'dm' | 'both' | 'manual_review' | 'skipped';
  claimUrl: string;
  dmCopy: string | null;
}

export async function routeLead(leadId: string): Promise<RouteLeadResult> {
  pipelineLog('routing', 'Starting lead routing', { leadId });

  // 1. Fetch lead
  const [lead] = await db
    .select(releaseOnlyLead())
    .from(leads)
    .where(eq(leads.id, leadId));
  if (!lead) {
    pipelineWarn('routing', 'Lead not found', { leadId });
    throw new Error(`Lead not found: ${leadId}`);
  }

  // 2. Email filter
  const emailResult = lead.contactEmail
    ? filterEmail(lead.contactEmail)
    : { invalid: true, suspicious: false, reason: 'No email' };

  // 3. Management filter
  const repResult = detectRepresentation(lead.contactEmail, lead.bio);

  let route: 'email' | 'dm' | 'both' | 'manual_review' | 'skipped';

  // Hard gate: an existing relationship never routes to email or DM, and
  // records why in the representation signal Tim already reads.
  const relationship = existingRelationshipHold({
    handle: lead.linktreeHandle,
    displayName: lead.displayName,
    contactEmail: lead.contactEmail,
    instagramHandle: lead.instagramHandle,
    bio: lead.bio,
  });

  if (
    relationship ||
    lead.outreachRoute === 'manual_review' ||
    lead.hasRepresentation ||
    repResult.hasRepresentation
  ) {
    route = 'manual_review';
  } else if (!emailResult.invalid && lead.hasInstagram) {
    route = 'both';
  } else if (!emailResult.invalid) {
    route = 'email';
  } else if (lead.hasInstagram) {
    route = 'dm';
  } else {
    route = 'skipped';
  }

  pipelineLog('routing', 'Route determined', {
    leadId,
    route,
    hasRepresentation: repResult.hasRepresentation,
    existingRelationship: Boolean(relationship),
    emailInvalid: emailResult.invalid,
    hasInstagram: lead.hasInstagram,
  });

  // 6. One canonical token per lead, stored hashed. The plaintext is derived
  // on demand (lead-claim-token.ts), never persisted. The profile holds the
  // same hash, so the link we send resolves on the claim route.
  const tokenPair = await ensureLeadClaimToken({
    id: leadId,
    claimTokenHash: lead.claimTokenHash,
    claimTokenExpiresAt: lead.claimTokenExpiresAt,
  });
  const claimUrl = getOutboundClaimUrl(tokenPair.token);
  await persistLeadClaimToken(leadId, lead.creatorProfileId, tokenPair);

  // 7. Build DM copy if needed
  let dmCopy: string | null = null;
  if (route === 'dm' || route === 'both') {
    const [settings] = await db
      .select()
      .from(leadPipelineSettings)
      .where(eq(leadPipelineSettings.id, 1));

    const template = settings?.dmTemplate ?? DEFAULT_DM_TEMPLATE;

    dmCopy = template
      .replaceAll('{displayName}', lead.displayName ?? lead.linktreeHandle)
      .replaceAll('{claimLink}', claimUrl);
  }

  // 8. Update lead row
  await db
    .update(leads)
    .set({
      outreachRoute: route,
      outreachStatus: 'pending',
      emailInvalid: emailResult.invalid,
      emailSuspicious: emailResult.suspicious,
      emailInvalidReason: emailResult.reason,
      hasRepresentation: Boolean(
        relationship || lead.hasRepresentation || repResult.hasRepresentation
      ),
      representationSignal:
        relationship?.reason ?? repResult.signal ?? lead.representationSignal,
      dmCopy,
      updatedAt: new Date(),
    })
    .where(eq(leads.id, leadId));

  return { route, claimUrl, dmCopy };
}

import { createHash } from 'node:crypto';
import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { trackServerEvent } from '@/lib/analytics/runtime-aware';
import { defineRoute, publicAccess } from '@/lib/api/route-pipeline';
import { inquiryRecipient, inquiryTerritory } from '@/lib/contacts/inquiry';
import { db } from '@/lib/db';
import { profileInquiries } from '@/lib/db/schema/profile-inquiries';
import { sendStreamEmail } from '@/lib/email/gateway';
import { findBestTerritoryMatch } from '@/lib/inbox/territory';
import { isEmailSuppressed } from '@/lib/notifications/suppression';
import { createRateLimiter } from '@/lib/rate-limit/rate-limiter';
import { getClientIP } from '@/lib/rate-limit/utils';
import {
  getProfileById,
  getProfileContacts,
} from '@/lib/services/profile/queries';
import {
  classifyTurnstileFailure,
  isTurnstileConfigured,
  verifyTurnstileToken,
} from '@/lib/turnstile/verify';
import {
  inquiryMessage,
  inquirySchema,
  quotedText,
  type Submission,
} from './request';

function limiter(key: string, limit: number) {
  const name = 'profile-inquiry-' + key;
  return createRateLimiter({
    name,
    prefix: name,
    limit,
    window: '1 h',
    requireRedis: true,
    analytics: false,
    trafficClass: 'anonymous',
    algorithm: 'fixed-window',
  });
}
const visitor = limiter('visitor', 12);
const sender = limiter('sender', 5);
const contact = limiter('contact', 40);
const outage = limiter('outage', 1);
const outageContact = limiter('outage-contact', 4);
function digest(value: string) {
  return createHash('sha256').update(value.toLowerCase()).digest('hex');
}
async function limitStatus(control: ReturnType<typeof limiter>, key: string) {
  const result = await control.limit(digest(key));
  if (result.unavailable || result.degraded || result.backend === 'memory')
    return 503;
  return result.success ? 0 : 429;
}
function failed(status: number, data?: Submission, unconfirmed = false) {
  void trackServerEvent(
    status === 403 ? 'profile_inquiry_refused' : 'profile_inquiry_failed',
    { status, profileId: data?.profileId, category: data?.category }
  );
  return Response.json(
    unconfirmed ? { sent: false, unconfirmed } : { sent: false },
    { status }
  );
}

export const POST = defineRoute(
  {
    route: '/api/profile/inquiry',
    access: publicAccess(),
    rateLimit: async ({ request }) => {
      const blocked = await limitStatus(visitor, getClientIP(request));
      return blocked ? failed(blocked) : null;
    },
    body: {
      schema: inquirySchema,
      maxBodySize: 16384,
      redactParseErrors: true,
      invalidBody: () => ({ sent: false }),
    },
  },
  async ({ request, body: data }) => {
    try {
      const ip = getClientIP(request);
      const verification = isTurnstileConfigured()
        ? await verifyTurnstileToken(
            data.token,
            ip,
            new URL(request.url).hostname
          )
        : { success: false, reason: 'turnstile_not_configured' };
      if (
        !verification.success &&
        classifyTurnstileFailure(verification) === 'rejected'
      )
        return failed(403, data);
      if (!verification.success) {
        const reduced = await limitStatus(outage, ip);
        if (reduced) return failed(reduced, data);
      }
      const senderLimit = await limitStatus(sender, data.email);
      if (senderLimit) return failed(senderLimit, data);
      return await deliver(
        data,
        !verification.success,
        request.headers.get('x-vercel-ip-country')
      );
    } catch {
      return failed(503);
    }
  }
);

async function deliver(
  data: Submission,
  degraded: boolean,
  country: string | null
) {
  const { profileId, requestId, category, email } = data;
  const profile = await getProfileById(profileId);
  if (!profile?.isPublic || !profile.isClaimed) return failed(404, data);
  const city = data.category === 'booking' ? data.city : null;
  const contacts = await getProfileContacts(profileId);
  const selected = findBestTerritoryMatch(
    contacts.filter(item => inquiryRecipient(item)?.category === category),
    inquiryTerritory(city, country)
  );
  if (!selected?.email) return failed(404, data);
  const to = selected.email;
  const blocked =
    (await limitStatus(contact, to)) ||
    (degraded && (await limitStatus(outageContact, to)));
  if (blocked) return failed(blocked, data);
  if ((await isEmailSuppressed(to)).suppressed) return failed(422, data);
  const name = inquiryRecipient(selected)?.name;
  const message = inquiryMessage(data);
  const context = {
    ...data,
    website: undefined,
    token: undefined,
    requestId: undefined,
    recipientHash: digest(to),
    delivery: 'sending',
  };
  const saved = await db
    .insert(profileInquiries)
    .values({
      id: requestId,
      creatorProfileId: profileId,
      category,
      visitorEmail: email,
      visitorCity: city,
      message,
      context,
    })
    .onConflictDoNothing()
    .returning({ id: profileInquiries.id });
  if (!saved.length) {
    const [prior] = await db
      .select()
      .from(profileInquiries)
      .where(eq(profileInquiries.id, requestId))
      .limit(1);
    if (
      !prior ||
      prior.creatorProfileId !== profileId ||
      prior.category !== category ||
      prior.visitorEmail !== email ||
      prior.message !== message ||
      prior.context?.recipientHash !== context.recipientHash
    )
      return failed(409, data);
    if (prior.context?.delivery === 'accepted')
      return Response.json({ sent: true, name });
    // A timeout may hide an accepted email. Only a confirmed failure releases
    // the row for one retry, even on transports without idempotency support.
    if (prior.context?.delivery !== 'failed') return failed(409, data, true);
    const acquired = await db
      .update(profileInquiries)
      .set({ context })
      .where(
        and(
          eq(profileInquiries.id, requestId),
          drizzleSql`${profileInquiries.context}->>'delivery' = 'failed'`
        )
      )
      .returning({ id: profileInquiries.id });
    if (!acquired.length) return failed(409, data, true);
  }
  try {
    const result = await sendStreamEmail({
      stream: 'transactional',
      purpose: 'profile-inquiry',
      consent: { basis: 'artist-request', evidence: selected.id },
      to,
      replyTo: email,
      idempotencyKey: 'profile-inquiry/' + requestId,
      subject:
        category === 'booking'
          ? 'Booking inquiry via Jovie'
          : 'Press inquiry via Jovie',
      text: `A visitor sent this from the artist’s Jovie page (jov.ie/${profile.usernameNormalized}). Reply by email to reach them.\n\nVisitor’s words:\n${quotedText(message)}`,
    });
    const delivery =
      result.status === 'sent'
        ? 'accepted'
        : result.status === 'error' &&
            (!result.delivery || result.delivery === 'unknown')
          ? 'unknown'
          : 'failed';
    await db
      .update(profileInquiries)
      .set({ context: { ...context, delivery } })
      .where(eq(profileInquiries.id, requestId));
    if (result.status !== 'sent')
      return failed(502, data, delivery === 'unknown');
    void trackServerEvent('profile_inquiry_sent', { profileId, category });
    return Response.json({ sent: true, name });
  } catch {
    // Once delivery starts, a transport or persistence exception cannot prove rejection.
    return failed(503, data, true);
  }
}

import 'server-only';
import { and, eq } from 'drizzle-orm';
import { BASE_URL } from '@/constants/domains';
import type { withDbSessionTx } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { socialLinks, wrappedLinks } from '@/lib/db/schema/links';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { MAX_WEBSITE_LINKS } from '@/lib/profile/social-link-limits';
import { dashboardLinksLimiter } from '@/lib/rate-limit';
import { fetchSafeLink } from '@/lib/services/link-safety';
import {
  categorizeDomain,
  type DomainCategory,
} from '@/lib/utils/domain-categorizer';
import { generateShortId } from '@/lib/utils/url-encryption';
import { encryptUrlRawKey } from '@/lib/utils/url-encryption.server';

type Transaction = Parameters<Parameters<typeof withDbSessionTx>[0]>[0];

export async function checkWebsite(
  userId: string,
  profileId: string,
  url: string
): Promise<
  { error: string } | { destination: string; category: DomainCategory }
> {
  const limit = await dashboardLinksLimiter.limit(userId);
  if (!limit.success)
    return { error: 'Too many links. Try again in a minute.' };
  const [owner] = await db
    .select({ id: creatorProfiles.id })
    .from(creatorProfiles)
    .where(
      and(eq(creatorProfiles.id, profileId), eq(creatorProfiles.userId, userId))
    )
    .limit(1);
  if (!owner) return { error: 'Choose a page you own.' };
  const result = await fetchSafeLink(url, { readBody: false });
  if (!result.ok) return { error: result.reason };
  if (result.status < 200 || result.status >= 300) {
    return {
      error: `This page returned ${result.status}. Check the address and try again.`,
    };
  }
  const category = await categorizeDomain(result.finalUrl);
  return { destination: result.finalUrl, category };
}

export async function saveWebsite(
  tx: Transaction,
  userId: string,
  profileId: string,
  title: string,
  check: Awaited<ReturnType<typeof checkWebsite>>
) {
  if ('error' in check) return check;
  const existing = await tx
    .select({ id: socialLinks.id })
    .from(socialLinks)
    .where(
      and(
        eq(socialLinks.creatorProfileId, profileId),
        eq(socialLinks.platform, 'website'),
        eq(socialLinks.isActive, true),
        eq(socialLinks.state, 'active')
      )
    )
    .limit(MAX_WEBSITE_LINKS);
  if (existing.length >= MAX_WEBSITE_LINKS) {
    return {
      error: `You can show ${MAX_WEBSITE_LINKS} website links. Remove one first.`,
    } as const;
  }
  const id = crypto.randomUUID();
  const shortId = `w_${generateShortId(16)}`;
  const publicUrl = new URL(`/out/${shortId}`, BASE_URL).href;
  await tx.insert(wrappedLinks).values({
    id,
    shortId,
    createdBy: userId,
    encryptedUrl: JSON.stringify(encryptUrlRawKey(check.destination)),
    domain: new URL(check.destination).hostname,
    kind: check.category.kind,
    category: check.category.category,
    titleAlias: check.category.alias ?? title,
  });
  await tx.insert(socialLinks).values({
    id,
    creatorProfileId: profileId,
    platform: 'website',
    platformType: 'websites',
    url: publicUrl,
    displayText: title,
    sortOrder: existing.length,
  });
  return { id, publicUrl } as const;
}

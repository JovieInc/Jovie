import 'server-only';

import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '@/lib/db';
import { discogReleases } from '@/lib/db/schema/content';
import { getLiveRecordingTitles } from '@/lib/discography/live-catalog';
import {
  assessMerchPhrase,
  type MerchPhraseAssessment,
  type MerchPhraseTier,
} from './phrase-wearability';

/**
 * A merch phrase must have a source Jovie can name back to the artist.  This
 * intentionally starts with catalog titles; lyrics are only eligible once they
 * are represented by a separate, rights-aware source record.
 */
export type MerchSourceType =
  | 'song_title'
  | 'album_title'
  | 'library_asset'
  | 'user_provided';

export interface MerchSource {
  readonly sourceType: MerchSourceType;
  readonly sourceText: string;
  readonly provenanceTitle: string;
  readonly rightsStatus: 'owned' | 'user_provided';
  /** Present only for an artist-owned Library asset selected by the artist. */
  readonly assetId?: string;
  /** A rendering reference, never a license to recreate the asset. */
  readonly assetUrl?: string;
}

export interface MerchSourceCandidate extends MerchSource {
  /** Standalone wearability, 0-100 (see phrase-wearability). */
  readonly merchScore: number;
  /** hero prints as the whole shirt; support works small; skip never prints. */
  readonly wearability: MerchPhraseTier;
  readonly whyItWorks: string;
}

function normalized(value: string): string {
  return value.trim().replaceAll(/\s+/g, ' ').toLocaleLowerCase();
}

function whyPhraseWorks(assessment: MerchPhraseAssessment): string {
  switch (assessment.tier) {
    case 'hero':
      return 'Works on its own: a stranger would wear it out without knowing the artist.';
    case 'support':
      return 'Wearable as a small chest print or under a graphic, not as the whole shirt.';
    case 'skip':
      return 'Needs context a stranger does not have, so Jovie will not lead with it.';
  }
}

export function rankMerchSources(
  sources: readonly Omit<MerchSource, 'rightsStatus'>[],
  options: { readonly artistName?: string | null } = {}
): readonly MerchSourceCandidate[] {
  const seen = new Set<string>();

  return sources
    .map(source => ({
      ...source,
      sourceText: source.sourceText.trim(),
      provenanceTitle: source.provenanceTitle.trim(),
    }))
    .filter(source => source.sourceText.length > 0)
    .filter(source => {
      const key = normalized(source.sourceText);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(source => {
      const assessment = assessMerchPhrase(source.sourceText, options);
      return {
        ...source,
        rightsStatus: 'owned' as const,
        merchScore: assessment.score,
        wearability: assessment.tier,
        whyItWorks: whyPhraseWorks(assessment),
      };
    })
    .sort(
      (left, right) =>
        right.merchScore - left.merchScore ||
        left.sourceText.localeCompare(right.sourceText)
    );
}

export async function getMerchSourceCandidates(
  profileId: string
): Promise<readonly MerchSourceCandidate[]> {
  const [recordings, releases] = await Promise.all([
    getLiveRecordingTitles(profileId, 20).then(titles =>
      titles.map(title => ({ title }))
    ),
    db
      .select({ title: discogReleases.title })
      .from(discogReleases)
      .where(
        and(
          eq(discogReleases.creatorProfileId, profileId),
          isNull(discogReleases.deletedAt)
        )
      )
      .orderBy(desc(discogReleases.updatedAt))
      .limit(20),
  ]);

  return rankMerchSources([
    ...recordings.map(recording => ({
      sourceType: 'song_title' as const,
      sourceText: recording.title,
      provenanceTitle: recording.title,
    })),
    ...releases.map(release => ({
      sourceType: 'album_title' as const,
      sourceText: release.title,
      provenanceTitle: release.title,
    })),
  ]).slice(0, 6);
}

/** A user can provide a phrase only when it is visibly in the current request. */
export function isExplicitUserProvidedSource(
  prompt: string,
  source: MerchSource
): boolean {
  return (
    source.sourceType === 'user_provided' &&
    source.rightsStatus === 'user_provided' &&
    normalized(prompt).includes(normalized(source.sourceText))
  );
}

/**
 * Current image generation accepts text only. Asset-backed merch must stay
 * blocked until the render pipeline can pass the exact asset through as a
 * reference/composite. Recreating an uploaded logo from a description is not
 * an acceptable fallback.
 */
export function requiresAssetPreservingRender(source: MerchSource): boolean {
  return source.sourceType === 'library_asset';
}

export function hasHumanSafeMerchContract(input: {
  readonly forbiddenCliches?: readonly string[] | null;
  readonly source?: MerchSource | null;
}): boolean {
  const hasNoPeopleRule = (input.forbiddenCliches ?? []).some(rule =>
    /no (?:fake )?(?:people|faces|portraits|models|human figures)/i.test(rule)
  );

  return (
    hasNoPeopleRule &&
    Boolean(input.source) &&
    !requiresAssetPreservingRender(input.source as MerchSource)
  );
}

export function isMerchDirectionHelpRequest(
  prompt: string | undefined
): boolean {
  return /\b(idk|i don't know|help me pick|pick (?:one|a)|use (?:a|my) (?:song )?lyric|actual (?:catalog|lyrics)|no (?:fake )?(?:people|faces|models)|these suck)\b/i.test(
    prompt ?? ''
  );
}

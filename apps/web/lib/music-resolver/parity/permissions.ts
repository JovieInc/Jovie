import type { Blocker } from './types';

export const YOUTUBE_API_METRIC_PERMISSIONS: Readonly<
  Record<
    'combinedSongScore' | 'youtubeOnlySongScore' | 'crossChannelTotals',
    'permitted' | 'not_permitted'
  >
> = {
  combinedSongScore: 'not_permitted',
  youtubeOnlySongScore: 'not_permitted',
  crossChannelTotals: 'not_permitted',
};

export const DEEZER_FEED = Object.freeze({
  termsUrl: 'https://developers.deezer.com/termsofuse',
  termsDate: '2026-10-27',
  reviewedOn: '2026-12-27',
  paidUsePermitted: false,
  legacyReadsEnabled: true,
});

export function deezerFeedAllowed(): boolean {
  return DEEZER_FEED.legacyReadsEnabled;
}

/** Public Musicfetch docs service slugs. One coverage row, not a local pass per service. */
export const MUSICFETCH_DOCUMENTED_SERVICES = [
  'amazon',
  'amazon-music',
  'anghami',
  'apple-music',
  'audiomack',
  'audius',
  'awa',
  'bandcamp',
  'boomplay',
  'deezer',
  'flo',
  'gaana',
  'i-heart-radio',
  'jio-saavn',
  'joox',
  'kkbox',
  'line-music',
  'napster',
  'netease',
  'pandora',
  'qobuz',
  'qq-music',
  'seven-digital',
  'shazam',
  'soundcloud',
  'spotify',
  'tidal',
  'tiktok',
  'trebel',
  'yandex',
  'youtube',
  'youtube-music',
] as const;

/**
 * MusicBrainz core data, including recording ids and url relationships, is
 * CC0. Caching an ISRC read is a local copy of that core data. Cover art and
 * other non-core datasets are not this grant.
 */
export const MUSICBRAINZ_DATA_LICENSE_URL =
  'https://musicbrainz.org/doc/About/Data_License';
export const MUSICBRAINZ_DATABASE_DOC_URL =
  'https://musicbrainz.org/doc/MusicBrainz_Database';

export const MUSICFETCH_DOCS_URL = 'https://musicfetch.io/docs';
export const MUSICFETCH_TERMS_URL = 'https://musicfetch.io/terms';
export const CHARTMETRIC_DOCS_URL = 'https://apidocs.chartmetric.com/llms.txt';

/**
 * Musicfetch terms fetched 2026-10-08, section 2: integrated cache and display
 * inside the product is allowed. A substitutable aggregation or link-matching
 * service, and redistribution of API results as a standalone dataset, is not.
 * Live calls stay closed because the subscription is inactive (JOV-7323).
 */
export const MUSICFETCH_TERMS_REVIEWED_ON = '2026-10-08';

/** YouTube Terms of Service, dated on the page, retrieved for this review. */
export const YOUTUBE_OEMBED_TERMS_URL = 'https://www.youtube.com/t/terms';
export const YOUTUBE_OEMBED_TERMS_DATED = '2022-01-05';
export const YOUTUBE_OEMBED_TERMS_REVIEWED_ON = '2026-12-23';

/**
 * TIDAL Developer Terms cover TIDAL Embeds. The embeds overview lists oEmbed
 * as one way to create an embed and says using embeds accepts these terms.
 */
export const TIDAL_DEVELOPER_TERMS_URL =
  'https://developer.tidal.com/documentation/guidelines/guidelines-developer-terms';
export const TIDAL_EMBEDS_URL =
  'https://developer.tidal.com/documentation/embeds/embeds-overview';
export const TIDAL_DEVELOPER_TERMS_VERSION = '3.0';
export const TIDAL_DEVELOPER_TERMS_DATED = '2024-05-06';
export const TIDAL_OEMBED_TERMS_REVIEWED_ON = '2026-12-23';

/**
 * YouTube Terms dated 2022-01-05 permit showing videos through the embeddable
 * player. Automated access otherwise needs prior written permission.
 * This blocks oEmbed identity only. A MusicBrainz url-rel that Deezer confirms
 * is a different source and may name a YouTube or Tidal catalog URL.
 * youtube.com/oembed is the oEmbed.com-listed embed endpoint, not a documented
 * API Service (developers.google.com/youtube/oembed was 404 on review). Title
 * and author_name used to confirm an ISRC, without showing the player, are not
 * that embed permission. The oEmbed video type has no duration field, and
 * this review did not fetch a live response. A strict artist, title and
 * duration confirmation cannot be completed from the documented fields.
 * Unknown permission fails closed for this identity use.
 */
export const YOUTUBE_OEMBED_IDENTITY_BLOCKER: Blocker = {
  failure:
    'YouTube Terms of Service dated 2022-01-05 permit the embeddable player and otherwise prohibit automated access without prior written permission. youtube.com/oembed is the embed endpoint, not a documented API Service. The oEmbed video type has no duration field. Identity acquisition from title and author_name is not approved.',
  owner: 'JOV-7824',
  reviewTrigger:
    'Written permission covers commercial identity use of title and author_name, or counsel review records that the embed permission covers that use. A duration source still has to be reviewed before a strict confirmation.',
};

/**
 * TIDAL Developer Terms v3.0 dated 2024-05-06, retrieved 2026-12-23. Section
 * I.1 limits Developer Tools, including embeds, to non-commercial offerings.
 * Section I.2 requires TIDAL login credentials. Section II.1.4 prohibits
 * automated retrieval of catalog metadata. Section II.1.5 prohibits stored
 * databases of that metadata. tidal.com/oembed is not an oEmbed.com provider.
 * A reachable URL is not permission.
 */
export const TIDAL_OEMBED_IDENTITY_BLOCKER: Blocker = {
  failure:
    'TIDAL Developer Terms v3.0 (2024-05-06) cover embeds, including oEmbed. They limit Developer Tools to non-commercial offerings, require login credentials, and prohibit automated retrieval and stored databases of catalog metadata. tidal.com/oembed is not an oEmbed.com provider. A public URL is not permission.',
  owner: 'JOV-7824',
  reviewTrigger:
    'Written permission covers a commercial identity read of title and artist from tidal.com/oembed, including retention. Credentials alone do not lift the non-commercial limit.',
};

export const MUSICFETCH_LIVE_BLOCKER: Blocker = {
  failure:
    'MusicFetch returns 401 subscription not active. Do not renew the subscription or reactivate the trial.',
  owner: 'JOV-7323',
  reviewTrigger:
    'JOV-7323 records a non-renewal decision and the in-house resolver covers the call.',
};

export const MUSICFETCH_AGGREGATOR_BLOCKER: Blocker = {
  failure:
    'Musicfetch terms section 2 forbid a substitutable music-data aggregation or link-matching service and redistribution of API results as a standalone dataset.',
  owner: `Musicfetch terms reviewed ${MUSICFETCH_TERMS_REVIEWED_ON}`,
  reviewTrigger:
    'Terms change to permit a substitutable aggregator. This product still will not build one.',
};

export const CHARTMETRIC_ACCESS_BLOCKER: Blocker = {
  failure:
    'Independent source acquisition, per-use permissions, population/history coverage and canonical public projections are unverified. Public API documentation grants no data-use rights.',
  owner: 'JOV-7824 / JOV-7827 / JOV-7828',
  reviewTrigger:
    'The allocated implementation issue supplies permitted independent data, dated methodology/coverage receipts, canonical write/readback and deployed API/CLI/MCP evidence. No vendor token or spend is authorized by this catalog.',
};

export const CHARTMETRIC_SCORE_BLOCKER: Blocker = {
  failure:
    'Chartmetric Score is a vendor-owned opaque metric. This session does not copy or recompute it.',
  owner: 'Chartmetric',
  reviewTrigger:
    'A credentialed read is separately approved and the value is displayed as Chartmetric Score.',
};

export const SOCIALBLADE_RIGHTS_BLOCKER: Blocker = {
  failure:
    'Social Blade Developer Terms section 3.1 prohibit using API data in another product or a similar service. Public discovery samples do not grant product rights.',
  owner: 'JOV-7824 / Social Blade account owner',
  reviewTrigger:
    'Written permission covers Jovie product, API, CLI, MCP, retention and comparative use, or an independently permitted platform source replaces the vendor data.',
};

export const SOCIALBLADE_OPAQUE_BLOCKER: Blocker = {
  failure:
    'Social Blade grade and sbrank are proprietary. The sbrank query is disabled and falls back. Do not copy the formula.',
  owner: 'Social Blade',
  reviewTrigger:
    'A licensed display of the vendor grade is explicitly approved.',
};

export const SOCIALBLADE_HISTORY_BLOCKER: Blocker = {
  failure:
    'Requested archive depth can auto-downgrade, returned rows do not identify the granted history tier, and no permitted independent archive currently proves equivalent coverage.',
  owner: 'JOV-7824 / JOV-7829',
  reviewTrigger:
    'A permitted source returns actual samples with explicit coverage, gaps, buckets and freshness for the requested tier.',
};

export const SAME_NAME_LEASE_BLOCKER: Blocker = {
  failure:
    'Two same-name artists with no MusicBrainz id collapse on origin/main. Draft PR #20549 already groups that collision. Editing in-house.ts here would compete with the lease.',
  owner: 'JOV-7818',
  reviewTrigger:
    'PR #20549 merges, or the adopt worktree releases apps/web/lib/music-resolver/in-house.ts.',
  lease: {
    issue: 'JOV-7818',
    prs: [20549, 20552],
    files: ['apps/web/lib/music-resolver/in-house.ts'],
  },
};

export const CANONICAL_ASSERTION_BLOCKER: Blocker = {
  failure:
    'Revisioned assertion persistence and producer write/readback are unverified. Pure admission contracts do not prove a deployed ledger; PR #20549 is closed and unmerged.',
  owner: 'JOV-8470 / JOV-8503',
  reviewTrigger:
    'Read-only deployed schema inspection identifies the ledger to reuse; revisioned persistence, producer coverage and canonical write/readback receipts land under JOV-8470.',
};

export const PUBLIC_CONTRACT_BLOCKER: Blocker = {
  failure:
    'The public CLI contract is already on draft PR #20552. This session does not open a second contract.',
  owner: 'JOV-7818',
  reviewTrigger: 'PR #20552 merges, or its owner releases the CLI files.',
  lease: {
    issue: 'JOV-7818',
    prs: [20552],
    files: ['packages/jovie-cli/src/commands.ts'],
  },
};

export const FRESHNESS_BLOCKER: Blocker = {
  failure:
    'Freshness and shared cost controls need a vendor credential. A key without a local behavioral test is not a pass, and this session does not call vendors.',
  owner: 'Chartmetric and MusicFetch credential owners',
  reviewTrigger:
    'A credentialed adapter test proves freshness without spending unapproved credits.',
};

export const METERING_BLOCKER: Blocker = {
  failure:
    'Replay-safe anonymous, free, and paid metering needs the vendor accounts. This session does not invent a spend path.',
  owner: 'Chartmetric, MusicFetch, and Social Blade credential owners',
  reviewTrigger:
    'Vendor accounts exist and a local test meters a replay without a live paid call.',
};

export const STORY_ENGINE_BLOCKER: Blocker = {
  failure:
    'Story Engine outreach and webhook delivery are not admitted. JOV-7788 and JOV-7789 stay unstarted.',
  owner: 'JOV-7788 / JOV-7789',
  reviewTrigger: 'Those issues are explicitly admitted for outreach.',
};

export const PRODUCTION_CERTIFICATION_BLOCKER: Blocker = {
  failure:
    'No deployed SHA and no seven-day production soak for resolver parity.',
  owner: 'JOV-7833 / production release controller',
  reviewTrigger:
    'A Production Verified marker exists for the resolver parity head, plus the seven-day soak named on JOV-7833.',
};

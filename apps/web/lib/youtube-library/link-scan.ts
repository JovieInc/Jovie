import { catalogUrlTarget } from '@/lib/music-resolver/catalog-url';
import { JOVIE_SMART_LINK_HOSTS, parseHttpUrl } from './link-inspect';

/**
 * Find every link a video description sends people through, and say what Jovie
 * may do with each. Pure: no network, no storage, no view counts.
 *
 * YouTube's API does not say which songs a video uses, so a song with no link
 * is out of reach here. Never fill that gap by reading the watch page.
 */
export type VideoLinkKind =
  | 'jovie'
  | 'music'
  | 'bio'
  | 'smart'
  | 'short'
  | 'shop'
  | 'social'
  | 'video'
  | 'other';

/**
 * `swap`: names one song or album, so a Jovie link can go to the same one.
 * `ask`: the creator has to say where it leads. `keep`: never touched.
 */
export type VideoLinkTreatment = 'already' | 'swap' | 'ask' | 'keep';

export type VideoLinkKeepReason =
  | 'affiliate'
  | 'credit-text'
  | 'hidden-destination'
  | 'not-a-listening-link';

export interface VideoLink {
  /** Exactly the characters in the description, trailing punctuation excluded. */
  readonly raw: string;
  readonly start: number;
  readonly end: number;
  readonly host: string;
  readonly kind: VideoLinkKind;
  readonly treatment: VideoLinkTreatment;
  readonly keepReason: VideoLinkKeepReason | null;
  /** `spotify:<id>` style identity. Never a title. */
  readonly sourceKey: string | null;
  /** The app the link opens, when it opens exactly one. */
  readonly service: string | null;
}

const LINK = /https?:\/\/[^\s<>"'`]+/gi;
const TRAILING = /[.,;:!?'"*_~…。、，！？]+$/u;

const MUSIC_HOSTS = [
  'spotify.com',
  'music.apple.com',
  'itunes.apple.com',
  'soundcloud.com',
  'deezer.com',
  'tidal.com',
  'bandcamp.com',
  'beatport.com',
  'audiomack.com',
  'pandora.com',
  'music.youtube.com',
  'music.amazon.com',
] as const;
const BIO_HOSTS = [
  'linktr.ee',
  'beacons.ai',
  'bio.link',
  'bio.site',
  'lnk.bio',
  'campsite.bio',
  'allmylinks.com',
  'carrd.co',
  'solo.to',
  'stan.store',
  'komi.io',
] as const;
const SMART_HOSTS = [
  'lnk.to',
  'ffm.to',
  'smarturl.it',
  'fanlink.to',
  'fanlink.tv',
  'hypeddit.com',
  'orcd.co',
  'distrokid.com',
  'song.link',
  'album.link',
  'songwhip.com',
  'push.fm',
  'found.ee',
  'toneden.io',
  'biglink.to',
  'linkfire.com',
  'bfan.link',
  'too.fm',
] as const;
const SHORT_HOSTS = [
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'buff.ly',
  'rebrand.ly',
  'cutt.ly',
  'is.gd',
  'shorturl.at',
] as const;
/** The creator is paid per sale, or the program forbids a link in front. */
const AFFILIATE_HOSTS = [
  'amzn.to',
  'amzn.com',
  'a.co',
  'geni.us',
  'shareasale.com',
  'rstyle.me',
  'liketk.it',
  'shopltk.com',
  'howl.me',
  'howl.link',
  'magik.ly',
  'kit.co',
  'prf.hn',
  'sjv.io',
  'pxf.io',
  'awin1.com',
  'anrdoezrs.net',
  'jdoqocy.com',
  'skimresources.com',
  'bhpho.to',
  'sweetwater.sjv.io',
] as const;
const AFFILIATE_PARAMS = new Set([
  'tag',
  'ascsubtag',
  'aff',
  'aff_id',
  'affid',
  'affiliate',
  'affiliate_id',
  'afftrack',
  'irclickid',
  'irgwc',
  'ref',
  'referral',
  'referral_code',
  'refcode',
  'rfsn',
  'coupon',
  'discount',
  'promo',
  'partner',
]);
/** Apple's own partner tokens sit on music links, which are otherwise fair game. */
const APPLE_PARTNER_PARAMS = new Set(['at', 'ct', 'itscg', 'itsct']);
const SHOP_HOSTS = [
  'etsy.com',
  'ebay.com',
  'teespring.com',
  'redbubble.com',
  'bestbuy.com',
  'bhphotovideo.com',
  'sweetwater.com',
  'patreon.com',
  'ko-fi.com',
  'buymeacoffee.com',
  'gumroad.com',
  'merchbar.com',
] as const;
const SOCIAL_HOSTS = [
  'instagram.com',
  'tiktok.com',
  'twitter.com',
  'x.com',
  'facebook.com',
  'threads.net',
  'snapchat.com',
  'discord.gg',
  'discord.com',
  'twitch.tv',
  'reddit.com',
  'linkedin.com',
  'bsky.app',
] as const;
const LICENSE_HOSTS = [
  'creativecommons.org',
  'thmatc.co',
  'epidemicsound.com',
  'artlist.io',
  'ncs.io',
  'ncs.lnk.to',
  'incompetech.com',
  'bensound.com',
  'audiolibrary.com.co',
  'uppbeat.io',
  'musicbed.com',
] as const;
/**
 * Words that mark a credit the song's owner asked to appear as written. The
 * license is lost when the text changes, so nothing in that block is touched.
 */
const CREDIT_TEXT =
  /\b(?:creative commons|cc[- ]by|licen[cs]ed? (?:under|by|from|via|code|link)|royalty[- ]free|no copyright|copyright[- ]free|music promoted by|music provided by|free download\s*\/\s*stream|nocopyrightsounds|epidemic sound|thematic|artlist|uppbeat|audio library)\b/i;

function onHost(host: string, hosts: readonly string[]): boolean {
  return hosts.some(item => host === item || host.endsWith(`.${item}`));
}

function isAmazon(host: string): boolean {
  return /(?:^|\.)amazon\.(?:com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/.test(
    host
  );
}

/** Drop sentence punctuation, and a closing bracket the link never opened. */
function trimLink(raw: string): string {
  let value = raw;
  for (;;) {
    const before = value;
    value = value.replace(TRAILING, '');
    for (const [open, close] of [
      ['(', ')'],
      ['[', ']'],
      ['{', '}'],
    ] as const) {
      if (
        value.endsWith(close) &&
        value.split(close).length > value.split(open).length
      )
        value = value.slice(0, -1);
    }
    if (value === before) return value;
  }
}

function paid(url: URL, host: string, music: boolean): boolean {
  if (onHost(host, AFFILIATE_HOSTS) || isAmazon(host)) return true;
  for (const key of url.searchParams.keys()) {
    const name = key.toLowerCase();
    if (AFFILIATE_PARAMS.has(name)) return true;
    if (music && APPLE_PARTNER_PARAMS.has(name) && host.endsWith('apple.com'))
      return true;
  }
  return false;
}

/** The run of non-empty lines a link sits in. */
function blockAround(text: string, start: number, end: number): string {
  const before = text.slice(0, start).split(/\n[^\S\n]*\n/);
  const after = text.slice(end).split(/\n[^\S\n]*\n/);
  return `${before.at(-1) ?? ''}${text.slice(start, end)}${after[0] ?? ''}`;
}

function serviceOf(host: string): string | null {
  if (host.endsWith('spotify.com')) return 'spotify';
  if (host === 'music.apple.com' || host === 'itunes.apple.com')
    return 'apple_music';
  if (host.endsWith('deezer.com')) return 'deezer';
  if (host.endsWith('tidal.com')) return 'tidal';
  if (host.endsWith('soundcloud.com')) return 'soundcloud';
  if (host === 'music.youtube.com') return 'youtube_music';
  return null;
}

function kindOf(host: string): VideoLinkKind {
  if (onHost(host, JOVIE_SMART_LINK_HOSTS)) return 'jovie';
  // Amazon Music is still Amazon: its links carry the creator's tag.
  if (isAmazon(host) || onHost(host, AFFILIATE_HOSTS)) return 'shop';
  if (onHost(host, MUSIC_HOSTS)) return 'music';
  if (host === 'youtu.be' || onHost(host, ['youtube.com'])) return 'video';
  if (onHost(host, BIO_HOSTS)) return 'bio';
  if (onHost(host, SMART_HOSTS)) return 'smart';
  if (onHost(host, SHORT_HOSTS)) return 'short';
  if (onHost(host, SHOP_HOSTS)) return 'shop';
  if (onHost(host, SOCIAL_HOSTS)) return 'social';
  return 'other';
}

export function scanVideoLinks(description: string | null): VideoLink[] {
  const text = description ?? '';
  return [...text.matchAll(LINK)].flatMap(match => {
    const raw = trimLink(match[0]);
    const url = parseHttpUrl(raw);
    if (!url) return [];
    const start = match.index;
    const end = start + raw.length;
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const kind = kindOf(host);
    const sourceKey =
      kind === 'music' || kind === 'video'
        ? (catalogUrlTarget(raw.replace(/^http:/i, 'https:'))?.providerKey ??
          null)
        : null;
    const keep = (
      keepReason: VideoLinkKeepReason
    ): readonly [VideoLinkTreatment, VideoLinkKeepReason] => [
      'keep',
      keepReason,
    ];
    const decide = (): readonly [
      VideoLinkTreatment,
      VideoLinkKeepReason | null,
    ] => {
      if (kind === 'jovie') return ['already', null];
      if (paid(url, host, kind === 'music')) return keep('affiliate');
      if (
        onHost(host, LICENSE_HOSTS) ||
        CREDIT_TEXT.test(blockAround(text, start, end))
      )
        return keep('credit-text');
      if (kind === 'music') return [sourceKey ? 'swap' : 'ask', null];
      if (kind === 'smart' || kind === 'bio') return ['ask', null];
      if (kind === 'short') return keep('hidden-destination');
      return keep('not-a-listening-link');
    };
    const [treatment, keepReason] = decide();
    return [
      {
        raw,
        start,
        end,
        host,
        kind,
        treatment,
        keepReason,
        sourceKey: kind === 'music' ? sourceKey : null,
        service: kind === 'music' ? serviceOf(host) : null,
      },
    ];
  });
}

export interface ChannelLinkSummary {
  readonly videosRead: number;
  readonly videosWithLinks: number;
  readonly links: number;
  /** Links a Jovie link could replace: `swap` plus `ask`. */
  readonly replaceable: number;
  readonly videosToChange: number;
  readonly already: number;
  readonly byKind: Readonly<Record<VideoLinkKind, number>>;
  readonly byTreatment: Readonly<Record<VideoLinkTreatment, number>>;
}

/**
 * Counts only what the descriptions say. It never multiplies by views or
 * guesses clicks: YouTube forbids new metrics made from its data, and nobody
 * has measured a tap until a Jovie link is in place.
 */
export function summarizeChannelLinks(
  videos: readonly { readonly description: string | null }[]
): ChannelLinkSummary {
  const byKind: Record<VideoLinkKind, number> = {
    jovie: 0,
    music: 0,
    bio: 0,
    smart: 0,
    short: 0,
    shop: 0,
    social: 0,
    video: 0,
    other: 0,
  };
  const byTreatment: Record<VideoLinkTreatment, number> = {
    already: 0,
    swap: 0,
    ask: 0,
    keep: 0,
  };
  let links = 0;
  let videosWithLinks = 0;
  let videosToChange = 0;
  for (const video of videos) {
    const found = scanVideoLinks(video.description);
    links += found.length;
    if (found.length) videosWithLinks += 1;
    if (found.some(l => l.treatment === 'swap' || l.treatment === 'ask'))
      videosToChange += 1;
    for (const link of found) {
      byKind[link.kind] += 1;
      byTreatment[link.treatment] += 1;
    }
  }
  return {
    videosRead: videos.length,
    videosWithLinks,
    links,
    replaceable: byTreatment.swap + byTreatment.ask,
    videosToChange,
    already: byTreatment.already,
    byKind,
    byTreatment,
  };
}

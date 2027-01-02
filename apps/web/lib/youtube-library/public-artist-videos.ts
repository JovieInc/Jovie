import 'server-only';

import {
  and,
  asc,
  desc,
  sql as drizzleSql,
  eq,
  gt,
  inArray,
} from 'drizzle-orm';
import { cache } from 'react';
import { db } from '@/lib/db';
import { socialLinks as links } from '@/lib/db/schema/links';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  youtubeVideos as videos,
  type YouTubeThumbnailSet,
} from '@/lib/db/schema/youtube-library';
import { hasYouTubeDataApiKey } from '@/lib/youtube/resolve-channel';
import type { ArtistVideo } from './artist-video';
import { STAGED_PUBLIC_UPLOAD } from './public-upload-state';

function thumbnail(id: string, set: YouTubeThumbnailSet | null) {
  for (const image of [
    set?.maxres,
    set?.medium,
    set?.standard,
    set?.high,
    set?.default,
  ]) {
    if (!image?.url || !URL.canParse(image.url)) continue;
    const url = new URL(image.url);
    if (
      url.origin === 'https://i.ytimg.com' &&
      !url.username &&
      !url.password &&
      (url.pathname.startsWith(`/vi/${id}/`) ||
        url.pathname.startsWith(`/vi_webp/${id}/`))
    ) {
      return url.href;
    }
  }
  return null;
}

async function readVideos(creatorProfileId: string): Promise<ArtistVideo[]> {
  const rows = await db
    .select({
      url: links.url,
      evidence: links.evidence,
      video: {
        id: videos.videoId,
        channel: videos.channelId,
        title: videos.title,
        pictures: videos.currentThumbnails,
        durationSeconds: videos.durationSeconds,
        publishedAt: videos.publishedAt,
      },
    })
    .from(links)
    .innerJoin(
      creatorProfiles,
      and(
        eq(creatorProfiles.id, links.creatorProfileId),
        eq(creatorProfiles.isPublic, true)
      )
    )
    .innerJoin(
      videos,
      and(
        eq(videos.creatorProfileId, links.creatorProfileId),
        drizzleSql`${videos.channelId} = substring(${links.url} from '/channel/(UC[A-Za-z0-9_-]{22})/?$')`,
        inArray(videos.privacyStatus, ['public', STAGED_PUBLIC_UPLOAD]),
        gt(videos.lastSyncedAt, new Date(Date.now() - 28 * 86_400_000))
      )
    )
    .where(
      and(
        eq(links.creatorProfileId, creatorProfileId),
        eq(links.platform, 'youtube'),
        eq(links.isActive, true),
        eq(links.state, 'active'),
        eq(links.verificationStatus, 'verified')
      )
    )
    .orderBy(desc(videos.publishedAt), asc(videos.videoId));
  const unique = new Map<string, ArtistVideo>();
  for (const { url, evidence, video } of rows) {
    const sources = evidence?.sources;
    const signals = evidence?.signals;
    const channel =
      /^https:\/\/(?:www\.)?youtube\.com\/channel\/(UC[\w-]{22})\/?$/.exec(
        url
      )?.[1];
    if (
      !channel ||
      video.channel !== channel ||
      !Array.isArray(sources) ||
      !sources.includes('artist_discovery_musicbrainz') ||
      !sources.includes('artist_discovery_wikidata') ||
      !Array.isArray(signals) ||
      !signals.includes(`youtube:channel:${channel}`) ||
      !/^[\w-]{11}$/.test(video.id) ||
      !video.title.trim()
    ) {
      continue;
    }
    unique.set(video.id, {
      id: video.id,
      title: video.title,
      thumbnail: thumbnail(video.id, video.pictures),
      durationSeconds: video.durationSeconds,
      publishedAt: video.publishedAt?.toISOString() ?? null,
    });
  }
  return [...unique.values()].sort((a, b) =>
    (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')
  );
}

/**
 * An artist's own videos for their public page, newest first. YouTube is only
 * where they live. A slow or failed read shows a page without videos, never a
 * broken page.
 */
export const getPublicArtistVideos = cache(
  async (creatorProfileId: string): Promise<ArtistVideo[]> => {
    if (!hasYouTubeDataApiKey()) return [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        readVideos(creatorProfileId),
        new Promise<ArtistVideo[]>(resolve => {
          timer = setTimeout(() => resolve([]), 500);
        }),
      ]);
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  }
);

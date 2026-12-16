import { z } from 'zod';
import { canonicalizeWaterfallUrl, type WaterfallIdentity } from './identity';
import {
  metadataText,
  metadataThumbnail,
  parseBandcampMetadata,
} from './metadata';
import { readPublicBody } from './public-http';
import {
  type FieldProvenance,
  type ProviderResult,
  runWaterfall,
  type WaterfallField,
  type WaterfallFields,
  type WaterfallProvider,
  type WaterfallResult,
  waterfallFieldNames,
} from './runner';

const oembedSchema = z.object({
  title: z.unknown().optional(),
  author_name: z.unknown().optional(),
  thumbnail_url: z.unknown().optional(),
});

function observed(
  source: string,
  values: Partial<Record<WaterfallField, string>>,
  confidence: number
): WaterfallFields {
  const provenance: FieldProvenance = {
    source,
    fetchedAt: new Date().toISOString(),
    confidence,
    cached: false,
  };
  const fields: WaterfallFields = {};
  for (const name of waterfallFieldNames) {
    const value = values[name];
    if (value) fields[name] = { value, provenance };
  }
  return fields;
}

function publicProvider(
  identity: WaterfallIdentity,
  fetcher: typeof fetch
): WaterfallProvider | undefined {
  if (
    (identity.platform === 'youtube' || identity.platform === 'soundcloud') &&
    identity.kind === 'track'
  ) {
    const endpoint = new URL(
      identity.platform === 'youtube'
        ? 'https://www.youtube.com/oembed'
        : 'https://soundcloud.com/oembed'
    );
    endpoint.searchParams.set('url', identity.url);
    endpoint.searchParams.set('format', 'json');
    const provider = `${identity.platform}_oembed`;
    return {
      provider,
      costTier: 0,
      async run(signal): Promise<ProviderResult> {
        const result = await readPublicBody(
          fetcher,
          endpoint.href,
          signal,
          'json'
        );
        if ('status' in result) return result;
        const payload = oembedSchema.safeParse(JSON.parse(result.body));
        if (!payload.success) return { status: 'upstream_error' };
        const { title, author_name, thumbnail_url } = payload.data;
        const fields = observed(
          provider,
          {
            title: metadataText(title),
            artist: metadataText(author_name),
            thumbnail: metadataThumbnail(thumbnail_url),
          },
          0.95
        );
        return Object.keys(fields).length > 0
          ? { status: 'ok', fields }
          : { status: 'upstream_error' };
      },
    };
  }
  if (
    identity.platform === 'bandcamp' &&
    (identity.kind === 'track' || identity.kind === 'album')
  ) {
    const kind = identity.kind;
    const provider = 'bandcamp_public';
    return {
      provider,
      costTier: 0,
      async run(signal): Promise<ProviderResult> {
        const result = await readPublicBody(
          fetcher,
          identity.url,
          signal,
          'html'
        );
        if ('status' in result) return result;
        const fields = observed(
          provider,
          parseBandcampMetadata(result.body, kind),
          0.9
        );
        return Object.keys(fields).length > 0
          ? { status: 'ok', fields }
          : { status: 'upstream_error' };
      },
    };
  }
}

export async function resolveWaterfallUrl(
  input: string,
  {
    fetcher,
    providerTimeoutMs,
  }: {
    fetcher: typeof fetch;
    providerTimeoutMs?: number;
  }
): Promise<WaterfallResult> {
  const identity = canonicalizeWaterfallUrl(input);
  if (!identity) return { fields: {}, providerStatus: [], degraded: false };

  const providers: WaterfallProvider[] = [
    {
      provider: 'input_url',
      costTier: 0,
      async run() {
        return {
          status: 'ok',
          fields: observed(
            'input_url',
            {
              platform: identity.platform,
              id: identity.id,
              url: identity.url,
              kind: identity.kind,
              artistSlug: identity.artist,
            },
            1
          ),
        };
      },
    },
  ];
  const metadata = publicProvider(identity, fetcher);
  if (metadata) providers.push(metadata);
  return runWaterfall(providers, {
    requiredFields: metadata
      ? ['id', 'url', 'kind', 'title', 'artist', 'thumbnail']
      : ['id', 'url', 'kind'],
    providerTimeoutMs,
  });
}

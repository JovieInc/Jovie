import { defaultTreeAdapter, parse } from 'parse5';
import { z } from 'zod';

const nameSchema = z.object({ name: z.unknown() });
const entitySchema = z.object({
  '@type': z.union([z.string(), z.array(z.string())]),
  name: z.unknown().optional(),
  byArtist: nameSchema.optional().catch(undefined),
  author: nameSchema.optional().catch(undefined),
  image: z.unknown().optional(),
});
const graphSchema = z.object({ '@graph': z.array(z.unknown()) });

export function metadataText(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 500) return;
  return value.trim() || undefined;
}

export function metadataThumbnail(value: unknown): string | undefined {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    !/^https:\/\//i.test(value) ||
    /[\u0000-\u001f\u007f\\]/.test(value)
  ) {
    return;
  }
  const url = URL.parse(value);
  if (url && !url.username && !url.password && !url.port) return url.href;
}

function bandcampEntity(json: string, expectedType: string) {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return;
  }
  const graph = graphSchema.safeParse(value);
  const candidates: unknown[] = graph.success
    ? graph.data['@graph']
    : Array.isArray(value)
      ? value
      : [value];
  for (const candidate of candidates) {
    const entity = entitySchema.safeParse(candidate);
    if (!entity.success) continue;
    const types = [entity.data['@type']].flat();
    if (
      types.some(
        type =>
          type === expectedType || type === `https://schema.org/${expectedType}`
      )
    ) {
      return entity.data;
    }
  }
}

export function parseBandcampMetadata(html: string, kind: 'track' | 'album') {
  const root = parse(html)
    .childNodes.filter(defaultTreeAdapter.isElementNode)
    .find(node => node.tagName === 'html');
  const head = root?.childNodes
    .filter(defaultTreeAdapter.isElementNode)
    .find(node => node.tagName === 'head');
  const expectedType = kind === 'track' ? 'MusicRecording' : 'MusicAlbum';
  let structured: ReturnType<typeof bandcampEntity>;
  let title: string | undefined;
  let thumbnail: string | undefined;
  for (const node of head?.childNodes ?? []) {
    if (!defaultTreeAdapter.isElementNode(node)) continue;
    if (node.tagName === 'meta') {
      const property = node.attrs.find(attr => attr.name === 'property')?.value;
      const content = node.attrs.find(attr => attr.name === 'content')?.value;
      if (property === 'og:title') title ??= metadataText(content);
      if (property === 'og:image') thumbnail ??= metadataThumbnail(content);
    } else if (
      node.tagName === 'script' &&
      node.attrs.some(
        attr =>
          attr.name === 'type' &&
          attr.value.toLowerCase() === 'application/ld+json'
      )
    ) {
      const script = node.childNodes.find(defaultTreeAdapter.isTextNode);
      if (script) structured ??= bandcampEntity(script.value, expectedType);
    }
  }
  return {
    title: metadataText(structured?.name) ?? title,
    artist:
      metadataText(structured?.byArtist?.name) ??
      metadataText(structured?.author?.name),
    thumbnail: metadataThumbnail(structured?.image) ?? thumbnail,
  };
}

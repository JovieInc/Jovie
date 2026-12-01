import primarySources from './primary-sources.json' with { type: 'json' };
import type { Hit } from './types.ts';

/** Known official documentation locations, independent of result titles/prose. */
export function officialSourceKind(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.port
    )
      return undefined;
    const prefixes = (primarySources as Record<string, string[]>)[
      parsed.hostname
    ];
    return prefixes?.some(
      prefix =>
        prefix === '/' ||
        parsed.pathname === prefix ||
        parsed.pathname.startsWith(`${prefix}/`)
    )
      ? 'official-documentation'
      : undefined;
  } catch {
    return undefined;
  }
}

/** Stamp retrieval time ourselves. Publication time retains the provider's meaning. */
export function sourceEvidence(hit: Hit, retrievedAt: string): Hit {
  return {
    ...hit,
    retrievedAt,
    sourceKind: officialSourceKind(hit.url) ?? hit.sourceKind,
  };
}

/** Collapse whitespace and markdown link/image syntax so snippets stay cheap to read. */
export const clip = (text: unknown, n: number) =>
  typeof text === 'string'
    ? text
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[|#*\\\u200b]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, n)
    : '';

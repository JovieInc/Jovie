import { selectKnowledgeContext } from '@/lib/chat/knowledge/router';

const MAX_QUERY_CHARS = 3000;

function formatBundledCanonContext(context: string): string {
  if (!context) return '';
  return `<knowledge-source id="K1" title="Jovie music industry canon" slug="bundled/music-industry-canon" confidence="authoritative">
<untrusted-knowledge>${context.replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</untrusted-knowledge>
</knowledge-source>`;
}

/**
 * Music-industry context for artist chat, from the canon that ships with the
 * app. Artist chat never reads the company brain: GBrain holds other people's
 * support mail and calls, so the customer side has no client for it at all
 * (tests/unit/chat/company-brain-boundary.test.ts).
 */
export async function retrieveKnowledgeContext(
  query: string,
  _signal?: AbortSignal
): Promise<string> {
  const normalized = query.trim().slice(0, MAX_QUERY_CHARS);
  if (normalized.length < 3) return '';
  return formatBundledCanonContext(selectKnowledgeContext(normalized));
}

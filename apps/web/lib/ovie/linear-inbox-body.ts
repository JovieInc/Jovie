/**
 * Operator Inbox bodies come from Linear issue descriptions (pen drafts, asks).
 * Normalize Linear-specific image nodes and route uploads.linear.app through a
 * founder-authorized same-origin proxy — never credentialed arbitrary URL relay.
 */

const LINEAR_IMAGE_TAG = /<linear-image\b[^>]*>([\s\S]*?)<\/linear-image>/gi;

/** Signed URLs carry a short-lived query; the proxy authorizes by key instead. */
const LINEAR_UPLOAD_URL =
  /^https:\/\/uploads\.linear\.app\/([a-zA-Z0-9._/-]+)(?:\?[^\s#]*)?$/i;

/**
 * Safe path segments only — no traversal via `..` or odd hosts. Linear serves
 * uploads as `<workspace uuid>/<uuid>/<uuid>`; `asset/` and `ws/` are legacy.
 */
export const LINEAR_UPLOAD_PATH =
  /^(?!.*\.\.)(?:asset|ws|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/[a-zA-Z0-9][a-zA-Z0-9._/-]*$/i;

export const LINEAR_UPLOAD_PROXY_PREFIX = '/api/admin/hud/linear-upload/';

export function linearUploadProxyPath(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith(LINEAR_UPLOAD_PROXY_PREFIX)) {
    const path = trimmed.slice(LINEAR_UPLOAD_PROXY_PREFIX.length);
    return LINEAR_UPLOAD_PATH.test(path) ? trimmed : null;
  }
  const match = LINEAR_UPLOAD_URL.exec(trimmed);
  if (!match) return null;
  const path = match[1];
  return LINEAR_UPLOAD_PATH.test(path)
    ? `${LINEAR_UPLOAD_PROXY_PREFIX}${path}`
    : null;
}

interface LinearImageAttrs {
  readonly src?: string;
  readonly url?: string;
  readonly alt?: string;
}

export function linearImageTagToMarkdown(text: string): string {
  return text.replace(LINEAR_IMAGE_TAG, (_full, json: string) => {
    try {
      const node = JSON.parse(json.trim()) as LinearImageAttrs & {
        readonly attrs?: LinearImageAttrs;
      };
      const data = node.attrs ?? node;
      const src = data.src ?? data.url;
      if (typeof src !== 'string' || !src.trim()) return '';
      const alt = typeof data.alt === 'string' ? data.alt : '';
      return `![${alt}](${src.trim()})`;
    } catch {
      return '';
    }
  });
}

const MARKDOWN_IMAGE = /!\[([^\]]*)\]\(([^)]+)\)/g;

/** External https images become plain links; Linear uploads become proxy paths. */
export function rewriteLinearMarkdownImages(markdown: string): string {
  return markdown.replace(MARKDOWN_IMAGE, (full, alt: string, src: string) => {
    const proxy = linearUploadProxyPath(src);
    if (proxy) return `![${alt}](${proxy})`;
    const trimmed = src.trim();
    if (/^https?:\/\//i.test(trimmed)) {
      const label = alt.trim() || 'image';
      return `[${label}](${trimmed})`;
    }
    return full;
  });
}

export function prepareOperatorInboxBody(
  description: string | null | undefined
): string {
  const text = (description ?? '').replace(/\r\n/g, '\n');
  return rewriteLinearMarkdownImages(linearImageTagToMarkdown(text)).trim();
}

export function linearAskEvidenceRefs(
  description: string | null | undefined,
  issueUrl: string
): readonly string[] {
  const refs = new Set<string>([issueUrl]);
  const prepared = prepareOperatorInboxBody(description);
  for (const match of prepared.matchAll(MARKDOWN_IMAGE)) {
    const proxy = linearUploadProxyPath(match[2]);
    if (proxy) refs.add(proxy);
  }
  return [...refs];
}

export function isOperatorInboxInlineImageRef(ref: string): boolean {
  return (
    ref.startsWith(LINEAR_UPLOAD_PROXY_PREFIX) ||
    ref.startsWith('/api/admin/hud/visual-qa/')
  );
}

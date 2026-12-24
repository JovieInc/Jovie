// The one PR-body check: `pnpm pr:open` enforces it before any GitHub write,
// and the advisory PR-body lint lane runs the same implementation. The rules
// themselves are not copied here — evaluateFleetRules (scripts/pr-fleet-rules.mjs)
// stays the server-side authority and is used as-is.

import {
  describeHit,
  scanPullRequestMetadata,
} from './anti-slop/brand-name-messages.mjs';
import { proseOnly } from './lib/pr-prose.mjs';
import {
  HOMEPAGE_PACK_REMEDIATION,
  isHomepageRenderingSource,
  readReferencePackEntry,
} from './lib/pr-reference-pack-body.mjs';
import { lintPrBody } from './lib/preflight-changed.mjs';
import { evaluateFleetRules } from './pr-fleet-rules.mjs';

export const PR_URL_PLACEHOLDER = '<PR URL, set after open>';

const CODESMITH_FOOTER_OPEN = '<!-- codesmith:footer -->';
const CODESMITH_FOOTER_CLOSE = '<!-- /codesmith:footer -->';

/**
 * Placeholder scan only. One complete codesmith footer, with nothing but
 * whitespace after it, is bot HTML. Any other shape stays in the scan.
 * @param {string} text
 */
function placeholderProse(text) {
  const start = text.indexOf(CODESMITH_FOOTER_OPEN);
  const end = text.indexOf(CODESMITH_FOOTER_CLOSE);
  if (
    start < 0 ||
    end < start ||
    text.indexOf(CODESMITH_FOOTER_OPEN, start + 1) !== -1 ||
    text.indexOf(CODESMITH_FOOTER_CLOSE, end + 1) !== -1 ||
    text.slice(end + CODESMITH_FOOTER_CLOSE.length).trim() !== ''
  )
    return text;
  return text.slice(0, start);
}

/** @param {{ title: string, body: string, labels?: string[], files: Array<{ filename: string, status?: string, patch?: string, previous_filename?: string }>, extra?: string[] }} input */
export function gate({ title, body, labels = [], files, extra = [] }) {
  const lint = lintPrBody({ body, title, labels, files, evaluateFleetRules });
  const packRequired = files.some(
    ({ filename, previous_filename }) =>
      isHomepageRenderingSource(filename) ||
      (previous_filename && isHomepageRenderingSource(previous_filename))
  );
  const errors = [
    ...(packRequired && !readReferencePackEntry(body)
      ? [HOMEPAGE_PACK_REMEDIATION]
      : []),
    ...lint.errors.map(e => e.message),
    ...scanPullRequestMetadata({ title, body }).map(describeHit),
    ...extra,
    ...[...placeholderProse(proseOnly(body)).matchAll(/<[^<>\n]{3,}>/g)]
      .map(m => m[0])
      .filter(
        t =>
          t !== PR_URL_PLACEHOLDER &&
          !/^<(?:!--|\/?(?:details|summary|br|hr|p|a|img|code|pre|kbd|sub|sup|b|i|em|strong|ul|ol|li|table|thead|tbody|tr|td|th|div|span)(?:\s[^>]*)?\/?>)/.test(
            t
          ) &&
          !/^<(?:\/?picture|source(?:\s+[\w-]+="[^"]*")+\s*\/?)>$/.test(t) &&
          !/^<https?:/.test(t)
      )
      .map(t => `placeholder: replace ${t} with real content`),
  ];
  return { errors, warnings: lint.warnings.map(w => w.message) };
}

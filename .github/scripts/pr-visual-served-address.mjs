import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const CONFIG = 'apps/web/next.config.js';
const RULE =
  /\{\s*source:\s*'(\/app\/[^']+)',\s*destination:\s*'(\/app\/[^']+)',?\s*(?:permanent:\s*\w+,?\s*)?\}/gu;
const PREFIX = '/:path*';

/** The signed-in redirects, in the order Next.js tries them. */
export function readMovedPages(root) {
  const file = path.join(root, CONFIG);
  if (!existsSync(file)) return [];
  const config = readFileSync(file, 'utf8');
  const start = config.indexOf('async redirects()');
  const end = config.indexOf('async rewrites()');
  const rules = [...config.slice(start, end).matchAll(RULE)].map(
    ([, source, destination]) => ({ source, destination })
  );
  if (start < 0 || end < start || !rules.length)
    throw new Error(`No signed-in redirects found in ${CONFIG}.`);
  return rules;
}

/** Where the app serves `url` now. The capture requires that exact address. */
export function servedAddress(url, rules) {
  for (const { source, destination } of rules) {
    if (source === url) return destination;
    if (!source.endsWith(PREFIX)) continue;
    const base = source.slice(0, -PREFIX.length);
    if (url === base || url.startsWith(`${base}/`))
      return destination.replace(PREFIX, url.slice(base.length));
  }
  return url;
}

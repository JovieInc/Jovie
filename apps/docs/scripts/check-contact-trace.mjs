import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import {
  articleRegistrySourceFiles,
  DEFAULT_REPOSITORY_ROOT,
} from '../lib/article-registry.mjs';

const tracePath = resolve(
  import.meta.dirname,
  '../.next/server/app/contact/page.js.nft.json'
);
const trace = JSON.parse(readFileSync(tracePath, 'utf8'));
const bundled = new Set(
  trace.files.map(path => resolve(dirname(tracePath), path))
);
const missing = articleRegistrySourceFiles()
  .filter(path => !bundled.has(path))
  .map(path => relative(DEFAULT_REPOSITORY_ROOT, path));

if (missing.length > 0) {
  throw new Error(
    `/contact function trace omits article registry inputs:\n${missing.join('\n')}`
  );
}

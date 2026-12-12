import { section } from '../pr-fleet-rules.mjs';
import { proseOnly } from './pr-prose.mjs';

const ENTRY = /^- homepage: ([a-f0-9]{64})$/m;
// The first enforcement slice covers source owned by the public homepage.
const HOMEPAGE_SOURCE =
  /^apps\/web\/(?:app\/\(home\)\/|components\/(?:homepage|features\/home)\/|data\/homepage\w*\.ts$)/;
const RENDERING_FILE = /\.(?:[jt]sx?|css|scss)$/;
const TEST_OR_STORY_FILE = /\.(?:test|spec|stories)\.[jt]sx?$/;

export const HOMEPAGE_PACK_ARGS = ['--surface', 'homepage', '--route', '/'];
export const HOMEPAGE_PACK_REMEDIATION = `reference-pack: add a homepage pack ID under ## Reference pack as "- homepage: <pack ID>". Please regenerate the pack with pnpm design:ref-pack ${HOMEPAGE_PACK_ARGS.join(' ')} --json.`;

/** @param {string} file */
export function isHomepageRenderingSource(file) {
  return (
    HOMEPAGE_SOURCE.test(file) &&
    RENDERING_FILE.test(file) &&
    !TEST_OR_STORY_FILE.test(file)
  );
}

/** @param {string} body */
export function readReferencePackEntry(body) {
  return proseOnly(section(body, 'Reference pack', 2)).match(ENTRY)?.[1];
}

#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"apps/web/data/customer-changelog-picture-baseline.json","semantic":"combine-safe"}
// Frozen receipt IDs. New unillustrated IDs fail, removed IDs never block a merge.
// Deterministic check of the customer changelog editorial overlay against the
// published CHANGELOG.md. See docs/CHANGELOG_PUBLICATION.md ("Headlines").
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import {
  checkChangelogPictures,
  checkEditorialOverlay,
  isChangelogCapture,
} from './lib/customer-changelog-editorial.mjs';

const OVERLAY = '../apps/web/data/customer-changelog-editorial.json';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const source = {
  markdown: read('../CHANGELOG.md'),
  overlay: JSON.parse(read(OVERLAY)),
  migrations: JSON.parse(
    read('../apps/web/data/customer-changelog-permalink-migrations.json')
  ),
};
const { errors, checked } = checkEditorialOverlay(source);
const captures = JSON.parse(
  read('../apps/web/data/customer-changelog-captures.json')
);
const exists = src =>
  existsSync(new URL('../apps/web/public' + src, import.meta.url));
if (!exists('/images/changelog/sidebar-announcement.webp'))
  errors.push('Missing sidebar-announcement fallback art.');
errors.push(
  ...checkChangelogPictures({
    ...source,
    legacyIds: JSON.parse(
      read('../apps/web/data/customer-changelog-picture-baseline.json')
    ),
    exists(src) {
      if (!exists(src)) return false;
      const bytes = readFileSync(
        new URL('../apps/web/public' + src, import.meta.url)
      );
      const digest = createHash('sha256').update(bytes).digest('hex');
      if (!isChangelogCapture(src, digest, captures))
        errors.push(
          src +
            ': recapture with apps/web/scripts/capture-changelog-pictures.mjs to verify fonts.'
        );
      return true;
    },
  })
);
if (errors.length) {
  process.stderr.write(
    `Customer changelog editorial overlay failed:\n${errors.map(error => `  - ${error}`).join('\n')}\n`
  );
  process.exit(1);
}
process.stdout.write(
  `Customer changelog editorial overlay ok (${checked} published entries).\n`
);

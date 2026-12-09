#!/usr/bin/env node
/**
 * jovie-layout-skeleton: async shells must reserve final geometry (JOV-17010).
 *
 *   node scripts/lint-layout-skeleton.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = join(here, '..');

/** @type {{ path: string, patterns: RegExp[] }[]} */
export const LAYOUT_SKELETON_CONTRACTS = [
  {
    path: 'components/features/dashboard/organisms/contacts-table/ContactsTableSkeleton.tsx',
    patterns: [
      /data-testid='contacts-table-loading'/,
      /<PageToolbar/,
      /UnifiedTableSkeleton/,
    ],
  },
  {
    path: 'app/app/(shell)/settings/SettingsRouteSkeleton.tsx',
    patterns: [
      /data-testid='settings-route-skeleton'/,
      /data-skeleton-slot='settings-section-header'/,
      /className='skeleton/,
    ],
  },
  {
    path: 'components/marketing/ClientFaqAccordion.tsx',
    patterns: [/hidden=\{!isOpen\}/, /faq-accordion__panel/],
  },
];

export function lintLayoutSkeleton() {
  const errors = [];
  for (const { path: relativePath, patterns } of LAYOUT_SKELETON_CONTRACTS) {
    const source = readFileSync(join(webRoot, relativePath), 'utf8');
    for (const pattern of patterns) {
      if (!pattern.test(source)) {
        errors.push(
          `${relativePath}: missing layout skeleton contract ${pattern.source}`
        );
      }
    }
  }
  const faqE2e = readFileSync(
    join(webRoot, 'tests/e2e/storybook-marketing-faq.spec.ts'),
    'utf8'
  );
  if (!/measureBufferedCls\(page/.test(faqE2e)) {
    errors.push(
      'tests/e2e/storybook-marketing-faq.spec.ts: missing Storybook CLS measurement'
    );
  }
  if (!/toBe\(0\)/.test(faqE2e)) {
    errors.push(
      'tests/e2e/storybook-marketing-faq.spec.ts: missing zero CLS assertion'
    );
  }
  return errors;
}

function main() {
  const errors = lintLayoutSkeleton();
  if (errors.length > 0) {
    for (const error of errors) console.error(error);
    process.exit(1);
  }
  console.log('lint-layout-skeleton: ok');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}

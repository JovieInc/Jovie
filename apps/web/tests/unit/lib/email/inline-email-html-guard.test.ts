/**
 * Guard for JOV-17955: a new email anywhere in the app must use the shared
 * layout. email-layout-guard.test.ts checks the emails already on it.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(__dirname, '../../../..');

/**
 * Emails outside the JOV-17955 audit that still write their own HTML. Shrink
 * only: move one onto the shared layout, then delete its line.
 * - today-email: two choices per idea, so it has no single button.
 * - proof-briefs: also sent under the LogYourBody brand.
 * - email-package, service: a filing to a music database and its correction.
 * - build-signature: a signature artists paste into their own mail app.
 */
const OUTSIDE_SHARED_LAYOUT = [
  'lib/content-universe/today-email.ts',
  'lib/email-signature/build-signature.ts',
  'lib/proof-briefs/email.ts',
  'lib/submission-agent/artifacts/email-package.ts',
  'lib/submission-agent/service.ts',
];
const INLINE_HTML = /\bhtml\s*[:=]\s*`/;
const SENDS_EMAIL = /\b(?:sendEmail|sendNotification)\b/;

function filesWritingInlineEmailHtml(): string[] {
  return ['lib', 'app'].flatMap(root =>
    readdirSync(join(WEB_ROOT, root), { recursive: true, encoding: 'utf8' })
      .filter(name => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
      .map(name => `${root}/${name}`)
      .filter(file => {
        const source = readFileSync(join(WEB_ROOT, file), 'utf8');
        return (
          INLINE_HTML.test(source) &&
          (root === 'lib' || SENDS_EMAIL.test(source))
        );
      })
  );
}

describe('inline email HTML guard (JOV-17955)', () => {
  it('finds no new hand-written email anywhere in the app', () => {
    expect(filesWritingInlineEmailHtml().sort()).toEqual(OUTSIDE_SHARED_LAYOUT);
  });
});

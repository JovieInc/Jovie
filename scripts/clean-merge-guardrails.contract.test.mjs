import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');
const read = path => readFileSync(resolve(root, path), 'utf8');

test('escaped clean-merge classes keep an earliest-layer regression guard', () => {
  assert.match(
    read('apps/web/components/features/referrals/ReferralStartApply.test.tsx'),
    /applies after in-tab OTP when SSR still says signed out/
  );
  assert.match(
    read('apps/web/lib/a11y/modal-focus-boundary.test.tsx'),
    /returns focus to returnFocusRef after a presentation swap while open/
  );
  assert.match(
    read(
      'apps/web/tests/components/profile/ProfileDrawerShell.opener-restore.interaction.test.tsx'
    ),
    /restores opener focus after a presentation swap while open/
  );
  assert.match(
    read('scripts/lib/__tests__/linear-issue-intake.test.mjs'),
    /matches bot title patterns without bare substring false positives/
  );
  assert.match(
    read('apps/web/tests/unit/ci/pr-visual-redirect-stub-capture.test.ts'),
    /resolves the real \/app\/insights redirect stub via helper analysis/
  );
  assert.match(
    read('scripts/clean-merges.contract.test.mjs'),
    /unreviewed mature merges stay unverified and do not count as clean/
  );
  assert.match(
    read('scripts/clean-merges.contract.test.mjs'),
    /pending until fix-forward window matures/
  );
});

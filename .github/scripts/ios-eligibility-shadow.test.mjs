import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { assessCandidate, readCandidate } from './ios-eligibility-shadow.mjs';

const source = fileURLToPath(
  new URL('./ios-eligibility-shadow.mjs', import.meta.url)
);
const workflow = readFileSync(
  new URL('../workflows/ios-testflight.yml', import.meta.url),
  'utf8'
);
const legacyPathspecs = workflow
  .match(/release_paths=\(\s*([\s\S]*?)\s*\)/)[1]
  .trim()
  .split(/\s+/);
const baseSha = 'a'.repeat(40);
const candidateSha = 'b'.repeat(40);
const iphone = 'apps/ios/Jovie/Core/APIClient.swift';
const mac = 'apps/ios/JovieMac.xcodeproj/project.pbxproj';
const macFiles = [
  mac,
  'apps/ios/JovieMac/MacComposerTextView.swift',
  'apps/ios/JovieMacTests/MacDevelopmentBoundaryTests.swift',
];
const shared = 'apps/ios/Packages/JovieKit/Sources/JovieKit/Chat.swift';
const api = 'apps/web/app/api/mobile/v1/approvals/route.ts';
const indirect = 'apps/web/lib/auth/session.ts';
const web = 'apps/web/app/(home)/page.tsx';
const checked = {
  kind: 'full-simulator-regression',
  sha: candidateSha,
  status: 'success',
};
const affected = {
  ...checked,
  kind: 'mobile-api-compatibility',
  impact: 'affected',
};
const unaffected = { ...affected, impact: 'unaffected' };
const evaluate = (paths, checks = {}, extra = {}) =>
  assessCandidate({
    baseSha,
    candidateSha,
    protectedMainSha: candidateSha,
    paths,
    checks,
    ...extra,
  });

test('the present upload selector qualifies true Mac-only paths; shadow does not', () => {
  for (const path of macFiles) {
    assert.ok(
      legacyPathspecs.some(p => path === p || path.startsWith(p + '/'))
    );
  }
  const result = evaluate(macFiles);
  assert.equal(result.decision, 'no-iphone-change');
  assert.deepEqual(result.scopes, ['mac']);
  assert.equal(result.canAuthorizeSigning, false);
});

test('iPhone-only approval is independent from failed web checkout and production promotion', () => {
  const checks = {
    nativeRegression: checked,
    webCheckout: { sha: candidateSha, status: 'failure' },
    productionVerified: { sha: candidateSha, status: 'failure' },
  };
  const receipt = evaluate([iphone], checks);
  assert.equal(receipt.decision, 'eligible-in-shadow');
  assert.deepEqual(receipt.scopes, ['iphone']);
  assert.equal(receipt.canAuthorizeSigning, false);
  assert.deepEqual(receipt, evaluate([iphone], checks));
});

test('exact full native regression is required for phone and shared dependency changes', () => {
  for (const nativeRegression of [
    undefined,
    { ...checked, kind: 'fast-unit-and-coverage' },
    { ...checked, status: 'skipped' },
    { ...checked, status: 'failure' },
    { ...checked, sha: baseSha },
    checked,
  ]) {
    const result = evaluate([shared], { nativeRegression });
    assert.equal(
      result.decision,
      nativeRegression === checked ? 'eligible-in-shadow' : 'hold'
    );
    assert.deepEqual(result.scopes, ['shared-native']);
  }
});

test('a compatible API-only or web-only change never needs an iPhone archive', () => {
  const webOnly = evaluate([web]);
  assert.equal(webOnly.decision, 'no-iphone-change');
  assert.equal(
    evaluate([api], { apiCompatibility: affected }).decision,
    'no-iphone-change'
  );
  assert.equal(
    evaluate([api]).reason,
    'exact-affected-api-compatibility-required'
  );
  const negative = { ...affected, status: 'failure' };
  assert.equal(
    evaluate([indirect], { apiCompatibility: negative }).decision,
    'hold'
  );
});

test('changed consumed API requires exact positive compatibility, even beside green native evidence', () => {
  for (const apiCompatibility of [
    undefined,
    { ...affected, status: 'failure' },
    { ...affected, sha: baseSha },
    unaffected,
    affected,
  ]) {
    const result = evaluate([iphone, api], {
      nativeRegression: checked,
      apiCompatibility,
    });
    assert.equal(
      result.decision,
      apiCompatibility === affected ? 'eligible-in-shadow' : 'hold'
    );
  }
});

test('mixed source changes with uncertain server impact fail closed', () => {
  for (const path of [
    indirect,
    web,
    'packages/config/src/serve.ts',
    'pnpm-lock.yaml',
  ]) {
    assert.equal(
      evaluate([iphone, path], { nativeRegression: checked }).reason,
      'exact-api-impact-required'
    );
    assert.equal(
      evaluate([iphone, path], {
        nativeRegression: checked,
        apiCompatibility: unaffected,
      }).decision,
      'eligible-in-shadow'
    );
    assert.equal(
      evaluate([iphone, path], {
        nativeRegression: checked,
        apiCompatibility: { ...unaffected, sha: baseSha },
      }).decision,
      'hold'
    );
  }
});

test('advisory assets, test-only changes and unclassified native paths cannot become upload candidates', () => {
  assert.equal(
    evaluate([
      'apps/ios/app-store/example.png',
      'apps/ios/JovieTests/APIClientTests.swift',
    ]).decision,
    'no-iphone-change'
  );
  assert.equal(
    evaluate(['apps/ios/OtherNativeTarget/Source.swift'], {
      nativeRegression: checked,
    }).reason,
    'unclassified-native-path'
  );
});

test('malformed, stale and already-released candidates hold or no-op', () => {
  assert.throws(
    () => evaluate([iphone], {}, { candidateSha: 'main' }),
    /full commit SHA/
  );
  assert.throws(
    () => evaluate(['apps/ios/Jovie/../JovieMac/Source.swift']),
    /canonical git path/
  );
  assert.equal(
    evaluate(
      [iphone],
      { nativeRegression: checked },
      { protectedMainSha: baseSha }
    ).reason,
    'not-exact-main'
  );
  assert.equal(
    evaluate([], {}, { baseSha: candidateSha }).reason,
    'same-generation'
  );
});

test('entry point binds real Git files, ancestry, and tracked main using a disposable fixture', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'ios-shadow-fixture-'));
  const env = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
  };
  const git = (...args) =>
    execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  const commit = name => {
    git('add', '.');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '-q',
      '-m',
      name
    );
    return git('rev-parse', 'HEAD');
  };
  try {
    git('init', '-q', '-b', 'main');
    writeFileSync(join(cwd, 'baseline'), 'v1');
    const base = commit('baseline');
    writeFileSync(join(cwd, 'checkout'), 'v2');
    const head = commit('web candidate');
    git('update-ref', 'refs/remotes/origin/main', head);

    const check = { baseSha: base, candidateSha: head, checks: {} };
    const receipt = JSON.parse(
      execFileSync(process.execPath, [source], {
        cwd,
        env,
        input: JSON.stringify({ ...check, paths: [iphone] }),
        encoding: 'utf8',
      })
    );
    assert.equal(
      receipt.decision,
      'no-iphone-change',
      'caller paths cannot replace Git diff'
    );
    assert.equal(receipt.candidateSha, head);
    assert.deepEqual(readCandidate(check, cwd), receipt);
    assert.equal(
      readCandidate({ ...check, candidateSha: base }, cwd).reason,
      'not-exact-main'
    );

    git('checkout', '-q', '--detach', base);
    writeFileSync(join(cwd, 'other'), 'diverged');
    const diverged = commit('unrelated baseline');
    assert.throws(
      () => readCandidate({ ...check, baseSha: diverged }, cwd),
      /not an ancestor/
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

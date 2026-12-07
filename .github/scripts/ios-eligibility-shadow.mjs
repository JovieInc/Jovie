import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// JOV-15000 shadow experiment only. The local remote-tracking ref and supplied
// check fixtures are not signing/production authority. The signed upload workflow
// must not consume this receipt. Run with: node --test .github/scripts/ios-eligibility-shadow.test.mjs
const SHA = /^[0-9a-f]{40}$/;

const PHONE = ['apps/ios/Jovie', 'apps/ios/Jovie.xcodeproj'];
const SHARED = ['apps/ios/Packages', 'apps/ios/config/JovieKit.source.json'];
const MAC = [
  'apps/ios/JovieMac',
  'apps/ios/JovieMac.xcodeproj',
  'apps/ios/JovieMacTests',
];
const SUPPORT = [
  'apps/ios/JovieTests',
  'apps/ios/JovieUITests',
  'apps/ios/scripts',
  'apps/ios/config',
  'fastlane',
  'Gemfile',
  'Gemfile.lock',
  'scripts/ios-best-practices-lint.sh',
  '.github/workflows/ios-ci.yml',
  '.github/workflows/ios-testflight.yml',
  '.github/scripts/testflight-release-lease.mjs',
  '.github/testflight-release-policy.json',
];
const ADVISORY = [
  'apps/ios/app-store',
  'apps/ios/benchmarks',
  'apps/ios/feature-status.csv',
  'apps/ios/README.md',
];
// Known direct boundaries. For any mixed web/package/root-lock change, use an
// exact compatibility/impact receipt instead of guessing transitive dependencies.
const CONSUMED_API = [
  'apps/web/app/api/mobile',
  'apps/web/lib/mobile',
  'apps/web/app/api/ovie/summer-cards',
  'apps/web/app/api/wallet/apple',
];
const SERVER = [
  'apps/web',
  'packages',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
];

function matches(path, roots) {
  return roots.some(root => path === root || path.startsWith(root + '/'));
}

function scope(path) {
  if (matches(path, PHONE)) return 'iphone';
  if (matches(path, SHARED)) return 'shared-native';
  if (matches(path, MAC)) return 'mac';
  if (matches(path, SUPPORT)) return 'native-support';
  if (matches(path, ADVISORY)) return 'advisory';
  if (matches(path, ['apps/ios'])) return 'unknown-native';
  if (matches(path, CONSUMED_API)) return 'consumed-api';
  if (matches(path, SERVER)) return 'possible-api-impact';
  return 'other';
}

function checkSha(value) {
  if (typeof value !== 'string' || !SHA.test(value)) {
    throw new TypeError('Expected a full commit SHA');
  }
}

function checkPath(path) {
  if (
    typeof path !== 'string' ||
    path.includes('\0') ||
    path
      .split('/')
      .some(segment => segment === '' || segment === '.' || segment === '..')
  ) {
    throw new TypeError('Expected a canonical git path');
  }
}

export function assessCandidate({
  baseSha,
  candidateSha,
  protectedMainSha,
  paths,
  checks = {},
}) {
  for (const sha of [baseSha, candidateSha, protectedMainSha]) checkSha(sha);
  if (!Array.isArray(paths))
    throw new TypeError('Expected Git paths as an array');
  for (const path of paths) checkPath(path);
  const scopes = [...new Set(paths.map(scope))].sort();
  const has = kind => scopes.includes(kind);
  const receipt = (decision, reason) => ({
    schema: 'jovie-ios-eligibility-shadow/v1',
    shadowOnly: true,
    canAuthorizeSigning: false,
    baseSha,
    candidateSha,
    scopes,
    decision,
    reason,
  });
  const exactPassed = (evidence, kind) =>
    evidence?.kind === kind &&
    evidence.sha === candidateSha &&
    evidence.status === 'success';

  if (candidateSha !== protectedMainSha)
    return receipt('hold', 'not-exact-main');
  if (baseSha === candidateSha) {
    if (paths.length)
      throw new Error('Same-generation diff cannot contain changes');
    return receipt('no-iphone-change', 'same-generation');
  }
  if (has('unknown-native')) return receipt('hold', 'unclassified-native-path');

  const requiresPhoneBuild = has('iphone') || has('shared-native');
  const compatibility = checks?.apiCompatibility;
  const exactCompatible = exactPassed(
    compatibility,
    'mobile-api-compatibility'
  );
  if (
    (has('consumed-api') ||
      (has('possible-api-impact') && compatibility?.impact === 'affected')) &&
    !(exactCompatible && compatibility.impact === 'affected')
  ) {
    return receipt('hold', 'exact-affected-api-compatibility-required');
  }
  if (!requiresPhoneBuild)
    return receipt('no-iphone-change', 'no-iphone-input-changed');
  if (
    has('possible-api-impact') &&
    !(
      exactCompatible &&
      ['affected', 'unaffected'].includes(compatibility.impact)
    )
  ) {
    return receipt('hold', 'exact-api-impact-required');
  }
  if (!exactPassed(checks?.nativeRegression, 'full-simulator-regression')) {
    return receipt('hold', 'exact-full-native-regression-required');
  }
  return receipt('eligible-in-shadow', 'scoped-checks-passed');
}

export function readCandidate(
  { baseSha, candidateSha, checks },
  cwd = process.cwd()
) {
  for (const sha of [baseSha, candidateSha]) checkSha(sha);
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  const protectedMainSha = git(
    'show-ref',
    '--verify',
    '--hash',
    'refs/remotes/origin/main'
  ).trim();
  if (candidateSha !== protectedMainSha) {
    return assessCandidate({
      baseSha,
      candidateSha,
      protectedMainSha,
      paths: [],
      checks,
    });
  }
  git('cat-file', '-e', candidateSha + '^{commit}');
  git('cat-file', '-e', baseSha + '^{commit}');
  try {
    git('merge-base', '--is-ancestor', baseSha, candidateSha);
  } catch (error) {
    if (error.status !== 1) throw error;
    throw new Error('Baseline is not an ancestor of candidate', {
      cause: error,
    });
  }
  // The deleted source and added destination of a cross-target move both matter.
  const paths = git(
    'diff',
    '--no-renames',
    '--name-only',
    '-z',
    baseSha,
    candidateSha,
    '--'
  )
    .split('\0')
    .filter(Boolean);
  return assessCandidate({
    baseSha,
    candidateSha,
    protectedMainSha,
    paths,
    checks,
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const receipt = readCandidate(JSON.parse(readFileSync(0, 'utf8')));
  process.stdout.write(JSON.stringify(receipt) + '\n');
}

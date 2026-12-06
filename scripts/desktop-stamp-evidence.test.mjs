// ci-lane: script-contract-node group=desktop-stamp-evidence
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { evaluateBaseDesignRatchet } from './design-system-base-ratchet.mjs';
import { evaluateDesktopReleaseGuard } from './desktop-release-guard.mjs';
import {
  deterministicReleaseStampFiles,
  releaseStampContents,
  releaseStampManifests,
  releaseStampNextVersion,
} from './lib/__tests__/fixtures/desktop-release-stamp.mjs';
import { readCustomerNote } from './lib/daily-changelog-publication.mjs';
import { evaluateFleetRules } from './pr-fleet-rules.mjs';
import { CUSTOMER_MARKER, draftBody, gate } from './pr-open.mjs';

const reconcile = fileURLToPath(
  new URL('./reconcile-desktop-stamp.sh', import.meta.url)
);

test('the canonical desktop stamp writer emits Fleet and internal changelog evidence', () => {
  const contents = releaseStampContents();
  const changedFiles = deterministicReleaseStampFiles.filter(
    path => contents.getBaseContent(path) !== contents.getHeadContent(path)
  );
  assert.ok(changedFiles.includes('packages/auth-routing/package.json'));
  const files = changedFiles.map(filename => ({
    filename,
    status: 'modified',
  }));
  const title = `chore(release): stamp desktop ${releaseStampNextVersion}`;
  const proof = `Desktop release guard passed across ${files.length} stamp files.`;
  const body = draftBody({ title, files, blastRadiusProof: proof });

  assert.deepEqual(gate({ title, body, files }).errors, []);
  assert.ok(body.includes(`- Proof: ${proof}`));
  assert.equal(body.split(CUSTOMER_MARKER).length, 2);
  assert.equal(readCustomerNote(body).reason, 'internal');
  assert.equal(
    readCustomerNote(body.replace(CUSTOMER_MARKER, '')).reason,
    'missing-metadata'
  );
  assert.equal(
    readCustomerNote(`${body}\n${CUSTOMER_MARKER}`).reason,
    'ambiguous'
  );

  const missingCitation = body.replace('GBrain: canon-ownership-json', '');
  const fleet = evaluateFleetRules({
    pr: { title, body: missingCitation },
    files,
  });
  assert.ok(fleet.errors.some(error => error.startsWith('locked-areas:')));
});

test('the stamp merges current source while preserving the certified release lineage', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'desktop-stamp-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const gitRaw = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' });
  const git = (...args) => gitRaw(...args).trim();
  const write = (path, content) => {
    const target = join(cwd, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  const commit = message => {
    git('add', '.');
    git('commit', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-b', 'main');
  git('config', 'user.name', 'Release Fixture');
  git('config', 'user.email', 'release@example.test');

  const { getBaseContent, getHeadContent } = releaseStampContents();
  for (const path of deterministicReleaseStampFiles)
    write(path, getBaseContent(path));
  const source = 'apps/web/app/page.tsx';
  write(source, 'export const color = "#abcdef";\n');
  const certified = commit('Certified source');

  const branch = `cursor/stable-desktop-publish-${certified.slice(0, 12)}`;
  git('switch', '-c', branch);
  for (const path of deterministicReleaseStampFiles)
    write(path, getHeadContent(path));
  const stamp = commit('Stamp certified source');

  git('switch', 'main');
  write(source, 'export const color = "var(--foreground)";\n');
  const current = commit('Remove the raw palette value');
  git('switch', branch);
  assert.equal(
    evaluateBaseDesignRatchet({ repoRoot: cwd, baseRef: current }).ok,
    false
  );

  execFileSync('bash', [reconcile, certified, current], { cwd });
  assert.equal(git('rev-parse', 'HEAD^1'), stamp);
  assert.equal(git('rev-parse', 'HEAD^1^'), certified);
  assert.equal(git('rev-parse', 'HEAD^2'), current);
  assert.equal(
    evaluateBaseDesignRatchet({ repoRoot: cwd, baseRef: current }).ok,
    true
  );
  assert.equal(
    git('show', 'HEAD:CHANGELOG.md'),
    getHeadContent('CHANGELOG.md').trim()
  );

  const changedFiles = git('diff', '--name-only', current, 'HEAD').split('\n');
  assert.deepEqual(
    changedFiles.sort(),
    [...deterministicReleaseStampFiles].sort()
  );
  const result = evaluateDesktopReleaseGuard({
    branch,
    changedFiles,
    versionedManifests: releaseStampManifests,
    getBaseContent: path => gitRaw('show', `${current}:${path}`),
    getHeadContent: path => gitRaw('show', `HEAD:${path}`),
  });
  assert.equal(result.releaseStampAuthorized, true);
});

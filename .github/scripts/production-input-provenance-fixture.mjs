import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { buildSbom, captureInputs } from './production-input-provenance.mjs';

export function fixture(t) {
  const base = realpathSync(
    mkdtempSync(resolve(tmpdir(), 'jovie-input-proof-'))
  );
  const root = resolve(base, 'repo');
  mkdirSync(root);
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Fixture');
  writeFileSync(resolve(root, 'page.tsx'), 'canonical page\n');
  writeFileSync(resolve(root, '.gitignore'), '.vercel/\n.env.local\n');
  mkdirSync(resolve(root, 'apps/web'), { recursive: true });
  for (const [path, contents] of [
    ['pnpm-lock.yaml', "lockfileVersion: '9.0'\n"],
    ['pnpm-workspace.yaml', "packages:\n  - 'apps/*'\n"],
    ['package.json', '{"name":"fixture","packageManager":"pnpm@9.15.9"}\n'],
    ['.npmrc', 'engine-strict=false\n'],
    ['.nvmrc', '22.23.2\n'],
    ['apps/web/package.json', '{"name":"@jovie/web"}\n'],
    ['apps/web/next.config.js', 'export default {}\n'],
    ['apps/web/vercel.json', '{}\n'],
  ])
    writeFileSync(resolve(root, path), contents);
  git('add', '.');
  git('-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'fixture');
  const sha = git('rev-parse', 'HEAD');
  const input = resolve(base, 'inputs.json'),
    artifact = resolve(base, 'artifact.json'),
    bound = resolve(base, 'deployment.json'),
    sbom = resolve(base, 'sbom.cdx.json');
  writeFileSync(
    sbom,
    JSON.stringify(
      buildSbom(
        {
          MIT: [
            { name: '@fixture/runtime', versions: ['1.2.3'], license: 'MIT' },
          ],
        },
        sha
      )
    )
  );
  const capture = (expectedSha = sha) =>
    captureInputs(root, expectedSha, input, sbom, {
      os: 'Linux',
      arch: 'X64',
      name: 'fixture-runner',
      environment: 'github-hosted',
      image: 'ubuntu24',
    });
  const makeOutput = () => {
    mkdirSync(resolve(root, '.vercel/output'), { recursive: true });
    writeFileSync(resolve(root, '.vercel/output/config.json'), '{"version":3}');
  };
  const ready = receipt => ({
    id: 'dpl_fixture123',
    url: 'fixture.vercel.app',
    target: 'production',
    readyState: 'READY',
    meta: {
      githubCommitSha: sha,
      jovieInputReceipt: receipt.digest,
      jovieArtifactDigest: receipt.artifact.digest,
      gitDirty: '1',
    },
  });
  return {
    root,
    sha,
    base,
    input,
    artifact,
    bound,
    sbom,
    git,
    makeOutput,
    ready,
    captureInputs: capture,
  };
}

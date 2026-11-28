#!/usr/bin/env node
/**
 * Does production still serve the release this post-deploy run resolved?
 *
 *   node scripts/golden-path-served-check.mjs --expected-sha SHA
 *     [--origin https://jov.ie] [--github-output FILE]
 *
 * Runs right before the Golden Path Certification job. When jov.ie already
 * serves a newer build, the run is superseded: it writes superseded=true and
 * a skipped-superseded summary, and the cert job is skipped instead of
 * running every step as blocked and ending green. The newer build is
 * certified by its own run. A build-info read failure writes
 * superseded=false, so the cert job runs and judges for itself (prod-cert
 * exits 3 when production moved). Always exits 0 on a decision.
 */
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { supersession } from './lib/prod-cert-carry.mjs';
import { readServedBuild } from './lib/prod-cert-probes.mjs';

const SHA = /^[0-9a-f]{40}$/u;

/**
 * @param {string[]} [argv]
 * @param {NodeJS.ProcessEnv} [env]
 * @param {typeof fetch} [fetchImpl]
 */
export async function main(
  argv = process.argv.slice(2),
  env = process.env,
  fetchImpl = fetch
) {
  const { values } = parseArgs({
    args: argv,
    options: {
      'expected-sha': { type: 'string' },
      origin: { type: 'string', default: 'https://jov.ie' },
      'github-output': { type: 'string' },
    },
  });
  const expectedSha = String(values['expected-sha'] ?? '');
  if (!SHA.test(expectedSha)) {
    process.stderr.write(
      'usage: golden-path-served-check.mjs --expected-sha SHA\n'
    );
    return 64;
  }
  let lines;
  let superseded = false;
  let servedSha = '';
  try {
    const served = await readServedBuild(String(values.origin), fetchImpl);
    servedSha = served.sha;
    const moved = supersession(expectedSha, served);
    superseded = moved !== null;
    lines = moved
      ? [
          `### Golden Path certification skipped-superseded`,
          `Production serves ${moved.servedSha.slice(0, 8)}; this run was resolved for ${moved.expectedSha.slice(0, 8)}. Nothing is certified or posted for either build: ${moved.servedSha.slice(0, 8)} is certified by its own post-deploy run.`,
        ]
      : [`Golden Path: production still serves ${expectedSha.slice(0, 8)}.`];
    if (moved)
      console.log(
        `::notice title=Golden Path skipped-superseded::production serves ${moved.servedSha.slice(0, 8)}, run resolved ${moved.expectedSha.slice(0, 8)}; certification skipped`
      );
  } catch (error) {
    lines = [
      `Served build unreadable (${error instanceof Error ? error.message : 'unknown'}); the cert job judges production itself.`,
    ];
    console.log(`::warning::${lines[0]}`);
  }
  for (const line of lines) console.log(line);
  if (env.GITHUB_STEP_SUMMARY)
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
  if (values['github-output'])
    appendFileSync(
      values['github-output'],
      `superseded=${superseded}\nserved_sha=${servedSha}\n`
    );
  return 0;
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  main().then(
    code => {
      process.exitCode = code;
    },
    error => {
      process.stderr.write(
        `${error instanceof Error ? error.message : error}\n`
      );
      process.exitCode = 2;
    }
  );
}

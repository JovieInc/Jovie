#!/usr/bin/env node
/**
 * Resolve the READY production deployment behind the jov.ie alias without
 * loading the canonical host in a browser battery. Matches postdeploy-probes
 * ownership inspection; omits git ancestry for lighter scheduled callers.
 *
 * Writes deployment_id, deployment_url, deployment_url_b64 to GITHUB_OUTPUT.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { vercelBin } from '../../scripts/lib/vercel-cli.mjs';

const { VERCEL_ORG_ID, GITHUB_OUTPUT } = process.env;

for (const key of ['VERCEL_ORG_ID', 'VERCEL_TOKEN']) {
  if (!process.env[key]) {
    console.error(
      `::error::${key} is required to resolve canonical production.`
    );
    process.exit(1);
  }
}

const bin = vercelBin();

function vercelJson(rest) {
  const out = execFileSync(
    bin[0],
    [
      ...bin.slice(1),
      ...rest,
      '--scope',
      VERCEL_ORG_ID,
      ...(process.env.VERCEL_TOKEN
        ? ['--token', process.env.VERCEL_TOKEN]
        : []),
    ],
    {
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  const start = out.search(/[[{]/u);
  return JSON.parse(out.slice(start));
}

const canonical = vercelJson(['inspect', 'jov.ie', '--format=json']);
const deploymentId = canonical?.id;
let deploymentUrl = canonical?.url;
const readyState = String(canonical?.readyState ?? '').toUpperCase();
const target = String(canonical?.target ?? '').toLowerCase();

if (!deploymentId?.startsWith('dpl_')) {
  console.error('::error::Canonical inspect omitted deployment id.');
  process.exit(1);
}
if (
  deploymentUrl &&
  !deploymentUrl.includes('://') &&
  deploymentUrl.endsWith('.vercel.app')
) {
  deploymentUrl = `https://${deploymentUrl}`;
}
deploymentUrl = String(deploymentUrl ?? '').replace(/\/$/, '');
const urlOk = /^https:\/\/jovie-[a-z0-9-]+-jovie\.vercel\.app$/.test(
  deploymentUrl
);
if (!urlOk || readyState !== 'READY' || target !== 'production') {
  console.error(
    '::error::Canonical production is not a READY production deployment on the immutable origin.'
  );
  process.exit(1);
}

const lines = [
  `deployment_id=${deploymentId}`,
  `deployment_url=${deploymentUrl}`,
  `deployment_url_b64=${Buffer.from(deploymentUrl, 'utf8').toString('base64')}`,
];
if (GITHUB_OUTPUT) {
  appendFileSync(GITHUB_OUTPUT, `${lines.join('\n')}\n`);
} else {
  process.stdout.write(`${lines.join('\n')}\n`);
}
console.log(
  `Resolved canonical production target: ${deploymentId} (${deploymentUrl}).`
);

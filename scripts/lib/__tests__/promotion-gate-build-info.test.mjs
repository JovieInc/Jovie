import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEPLOYMENT,
  LIVE_BASE,
  promoteSteps,
  runTrustedGate,
} from './fixtures/trusted-gate-step.mjs';

const CLI = readFileSync(
  resolve(import.meta.dirname, '../../promotion-gate-ci.mjs'),
  'utf8'
);
const CANDIDATE = 'a'.repeat(40);
const BUILD_INFO_SERVER = `
const answers = JSON.parse(process.argv[1]);
let reads = 0;
const server = require('node:http').createServer((_req, res) => {
  const [status, headers, body] = answers[Math.min(reads++, answers.length - 1)];
  res.writeHead(status, headers).end(body);
});
server.listen(0, '127.0.0.1', () => console.log(server.address().port));
`;
const CURL = execFileSync('which', ['curl'], { encoding: 'utf8' }).trim();
const LIMITED = [429, { 'x-vercel-mitigated': 'deny' }, 'Too Many Requests'];
const receipt = (over = {}) => [
  200,
  {},
  JSON.stringify({
    commitSha: LIVE_BASE,
    deploymentId: DEPLOYMENT,
    environment: 'production',
    ...over,
  }),
];

/** The real gate shell and real curl, with jov.ie answered by a local server. */
async function gateWithBuildInfo(...answers) {
  const server = spawn(
    process.execPath,
    ['-e', BUILD_INFO_SERVER, JSON.stringify(answers)],
    { stdio: ['ignore', 'pipe', 'inherit'] }
  );
  try {
    const [port] = await once(server.stdout, 'data');
    const proof = runTrustedGate(
      CLI,
      CANDIDATE,
      `#!/bin/bash\nexec '${CURL}' "\${@/https:\\/\\/jov.ie/http://127.0.0.1:${String(port).trim()}}"\n`
    );
    proof.cleanup();
    return { ...proof, log: `${proof.stdout}\n${proof.stderr}` };
  } finally {
    server.kill();
  }
}

describe('live build-info read inside the journey gate (JOV-17681)', () => {
  it('recovers from the three quick 429s that blocked run 50656576092', async () => {
    const proof = await gateWithBuildInfo(LIMITED, LIMITED, LIMITED, receipt());
    expect(proof.range.baseDeployedSha, proof.log).toBe(LIVE_BASE);
    expect(proof.range.unknown).toBe(false);
    expect(proof.output).toContain(`live_production_sha=${LIVE_BASE}`);
    expect(proof.log).toContain('read 3 failed: HTTP 429');
  }, 30_000);

  it.each([
    [
      'a refusal that time cannot clear',
      [403, { 'x-vercel-mitigated': 'deny' }, 'Forbidden'],
      'production build-info is unavailable: HTTP 403 (x-vercel-mitigated: deny)',
    ],
    [
      'invalid JSON',
      [200, {}, '<html>'],
      'production build-info was not valid JSON',
    ],
    [
      'a missing SHA',
      receipt({ commitSha: undefined }),
      'production build-info commitSha is not 40 hex characters',
    ],
  ])('still blocks on %s, with one reason', async (_label, answer, reason) => {
    const proof = await gateWithBuildInfo(answer);
    expect(proof.status).toBe(1);
    expect(proof.range.unknown).toBe(true);
    expect(proof.decision.decision).toBe('blocked');
    expect(proof.output).toContain('failure_subtype=journey_gate_blocked');
    expect(proof.log).toContain(`::error::${reason}`);
    expect(proof.log.match(/::error::production build-info/g)).toHaveLength(1);
  });

  it('hands the resolved live SHA to the no-rollback check at promotion', () => {
    const promote = promoteSteps().find(s => s.id === 'promote');
    expect(promote.env.LIVE_PRODUCTION_SHA).toBe(
      '${{ steps.journey-gate.outputs.live_production_sha }}'
    );
  });
});

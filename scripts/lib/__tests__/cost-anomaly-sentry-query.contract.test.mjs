import { execFile } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const exec = promisify(execFile);
const root = resolve(import.meta.dirname, '../../..');
const workflow = /** @type {any} */ (
  load(
    readFileSync(
      resolve(root, '.github/workflows/cost-anomaly-gate.yml'),
      'utf8'
    )
  )
);
const steps = workflow.jobs.evaluate.steps;
const RETIRED = '/api/0/organizations/jovie/events-stats/';
const SUPPORTED = '/api/0/organizations/jovie/events-timeseries/';

/**
 * Minute buckets for the requested window, plus Sentry's boundary bucket.
 * @param {URL} url
 * @param {number} total
 */
function series(url, total) {
  const start = Date.parse(`${url.searchParams.get('start')}Z`);
  const end = Date.parse(`${url.searchParams.get('end')}Z`);
  const minutes = (end - start) / 60000;
  return {
    timeSeries: [
      {
        yAxis: 'count()',
        groupBy: [],
        values: Array.from({ length: minutes + 1 }, (_, i) => ({
          timestamp: start + i * 60000,
          value: i === 0 ? total : i === minutes ? 999999 : 0,
          incomplete: i === minutes,
        })),
      },
    ],
  };
}

/**
 * Run the gate's real current, baseline and evaluate steps against a loopback
 * Sentry that answers the retired path with 410, as the live API does. The
 * first count is the current window; the rest are the four baseline weeks.
 * @param {number[]} counts
 * @param {(body: any) => any} [mutate]
 */
async function runGate(counts, mutate = body => body) {
  const scratch = mkdtempSync(join(tmpdir(), 'cost-anomaly-gate-'));
  /** @type {URL[]} */
  const requests = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '', 'http://fixture');
    if (url.pathname !== SUPPORTED) {
      response.writeHead(url.pathname === RETIRED ? 410 : 404).end('{}');
      return;
    }
    const total = counts[requests.length] ?? 0;
    requests.push(url);
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(mutate(series(url, total))));
  });
  await new Promise(done => server.listen(0, '127.0.0.1', () => done(null)));
  const address = /** @type {import('node:net').AddressInfo} */ (
    server.address()
  );
  /** @type {Record<string, string>} */
  const outputs = {};
  try {
    for (const id of ['current', 'baseline', 'evaluate']) {
      const output = join(scratch, id);
      const script = steps
        .find((/** @type {any} */ step) => step.id === id)
        .run.replaceAll('https://sentry.io', `http://127.0.0.1:${address.port}`)
        .replaceAll('--retry-delay 2', '--retry-delay 0')
        .replaceAll('${{ steps.current.outputs.count }}', outputs.count)
        .replaceAll('${{ steps.baseline.outputs.average }}', outputs.average);
      try {
        await exec('bash', ['-eo', 'pipefail', '-c', script], {
          cwd: root,
          timeout: 20000,
          env: {
            ...process.env,
            SENTRY_AUTH_TOKEN: 'fixture-only',
            SENTRY_ORG: 'jovie',
            SENTRY_PROJECT_ID: '123',
            LOOKBACK_MINUTES: '60',
            THRESHOLD_MULTIPLIER: '5',
            ABSOLUTE_FLOOR: '1000',
            GITHUB_OUTPUT: output,
          },
        });
      } catch (error) {
        const failure = /** @type {{ stderr?: string }} */ (error);
        return { failed: id, stderr: failure.stderr ?? '', outputs, requests };
      }
      if (!existsSync(output)) continue;
      for (const line of readFileSync(output, 'utf8').trim().split('\n')) {
        const at = line.indexOf('=');
        outputs[line.slice(0, at)] = line.slice(at + 1);
      }
    }
    return { failed: null, stderr: '', outputs, requests };
  } finally {
    await new Promise(done => server.close(done));
    rmSync(scratch, { recursive: true, force: true });
  }
}

describe('cost anomaly gate Sentry evidence', () => {
  it('reads the supported errors series when Sentry has retired events-stats', async () => {
    const result = await runGate([125, 11, 23, 251, 6]);
    expect(result.failed, result.stderr).toBeNull();
    expect(result.outputs).toMatchObject({
      count: '125',
      average: '72',
      status: 'normal',
    });
    expect(result.requests).toHaveLength(5);
    const week = 7 * 86_400_000;
    const starts = result.requests.map(url =>
      Date.parse(`${url.searchParams.get('start')}Z`)
    );
    for (const [index, url] of result.requests.entries()) {
      expect(url.searchParams.get('dataset')).toBe('errors');
      expect(url.searchParams.get('yAxis')).toBe('count()');
      expect(url.searchParams.get('interval')).toBe('1m');
      expect(url.searchParams.get('project')).toBe('123');
      if (index > 1) expect(starts[index - 1] - starts[index]).toBe(week);
    }
  }, 30000);

  it.each([
    ['five times the baseline', [695, 134, 134, 134, 134], '518% of baseline'],
    ['the absolute floor', [1100, 500, 500, 500, 500], 'absolute floor 1000'],
  ])(
    'still alerts on a spike past %s',
    async (_name, counts, reason) => {
      const result = await runGate(counts);
      expect(result.failed, result.stderr).toBeNull();
      expect(result.outputs.status).toBe('anomaly');
      expect(result.outputs.reason).toContain(reason);
    },
    30000
  );

  it.each([
    ['an empty body', () => ({})],
    ['no series', () => ({ timeSeries: [] })],
    ['the retired shape', () => ({ data: [[1, [{ count: 0 }]]] })],
    [
      'a missing minute',
      (/** @type {any} */ body) => {
        body.timeSeries[0].values.splice(1, 1);
        return body;
      },
    ],
  ])(
    'fails instead of counting zero for %s',
    async (_name, mutate) => {
      const result = await runGate([0], mutate);
      expect(result.failed).toBe('current');
      expect(result.outputs).toEqual({});
    },
    30000
  );

  it('checks out the evidence reader its query steps source', () => {
    const checkout = steps.findIndex((/** @type {any} */ step) =>
      step.with?.['sparse-checkout']?.includes(
        '.github/scripts/sentry-read-json.sh'
      )
    );
    const reader = steps.findIndex((/** @type {any} */ step) =>
      step.run?.includes('source .github/scripts/sentry-read-json.sh')
    );
    expect(checkout).toBeGreaterThanOrEqual(0);
    expect(checkout).toBeLessThan(reader);
  });

  it('keeps retired Sentry stats endpoints out of every workflow, action and CI script', () => {
    const offenders = [
      '.github/workflows',
      '.github/actions',
      '.github/scripts',
    ]
      .flatMap(dir =>
        readdirSync(resolve(root, dir), { recursive: true }).map(file =>
          join(dir, String(file))
        )
      )
      .filter(file => /\.(?:ya?ml|sh|mjs|py)$/.test(file))
      .filter(file =>
        /sentry\.io\/\S*\/events-stats\//.test(
          readFileSync(resolve(root, file), 'utf8')
        )
      );
    expect(offenders).toEqual([]);
  });
});

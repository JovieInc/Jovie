import { spawn } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FAKE_GH_SOURCE = fileURLToPath(
  new URL('./green-source-fake-gh.mjs', import.meta.url)
);

function readFileSyncSafe(path) {
  try {
    return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

function spawnController(scriptPath, spawnEnv) {
  return new Promise(resolveResult => {
    const child = spawn('bash', [scriptPath], {
      env: spawnEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      stdout += chunk;
    });
    child.stderr.on('data', chunk => {
      stderr += chunk;
    });
    child.on('error', error => {
      resolveResult({
        status: 1,
        stdout,
        stderr: `${stderr}${error.message}`,
        error,
      });
    });
    child.on('close', status => {
      resolveResult({ status, stdout, stderr, error: null });
    });
  });
}

export function createGreenSourceController({
  repoRoot,
  head,
  writerBody,
  checks,
}) {
  const greenChecksJson = JSON.stringify(checks);
  const sharedBin = mkdtempSync(join(tmpdir(), 'green-source-bin-'));
  const fakeGhPath = join(sharedBin, 'gh');
  // Wrapper keeps the committed shim as .mjs (Node ESM) while PATH looks up `gh`.
  writeFileSync(
    fakeGhPath,
    `#!/usr/bin/env bash\nexec node ${JSON.stringify(FAKE_GH_SOURCE)} "$@"\n`
  );
  chmodSync(fakeGhPath, 0o755);
  const scriptPath = resolve(repoRoot, 'scripts/auto-ready-green-drafts.sh');

  async function runController(snapshot, env = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'green-source-'));
    try {
      const states = Object.fromEntries(
        snapshot.map(pr => [
          String(pr.number),
          {
            data: {
              repository: {
                pullRequest: {
                  isDraft: pr.isDraft,
                  headRefOid: head,
                  headRefName: pr.headRefName,
                  baseRefName: pr.baseRefName,
                  body: pr.body ?? writerBody(pr.number),
                  author: Object.hasOwn(pr, 'rawAuthor')
                    ? pr.rawAuthor
                    : {
                        __typename: 'User',
                        login: pr.authorLogin ?? 'itstimwhite',
                      },
                  title: pr.title,
                  state: 'OPEN',
                  mergeable: pr.mergeable,
                  mergeStateStatus: pr.mergeStateStatus,
                  reviewDecision: pr.reviewDecision ?? '',
                  labels: { nodes: pr.labels },
                  timelineItems: { nodes: pr.timeline ?? [] },
                },
              },
            },
          },
        ])
      );
      writeFileSync(join(dir, 'snapshot.json'), JSON.stringify(snapshot));
      writeFileSync(join(dir, 'states.json'), JSON.stringify(states));
      writeFileSync(join(dir, 'checks.json'), greenChecksJson);
      writeFileSync(
        join(dir, 'suites.json'),
        JSON.stringify(
          snapshot[0]?.checkSuites ?? { total_count: 0, check_suites: [] }
        )
      );

      /** @type {NodeJS.ProcessEnv} */
      const spawnEnv = {
        ...process.env,
        PATH: `${sharedBin}:${process.env.PATH}`,
        GREEN_SOURCE_FAKE_DIR: dir,
        DRY_RUN: '1',
        MISSED_COHORT: '3',
        RUN_OFFSET: '0',
        TARGET_PR: '',
        TARGET_HEAD: '',
        GH_RETRY_ATTEMPTS: env.NON_JSON_COHORT_PAGE_ONCE ? '2' : '1',
        GH_RETRY_BASE_DELAY: '0',
        MERGEABLE_SETTLE_DELAYS: '0',
        JOVIE_API_STATE_DIR: join(dir, 'api-ledger'),
        GH_TOKEN: 'hermetic-controller-token',
        STATE_AFTER_FIRST_READ: '',
        COHORT_RESOURCE_LIMIT: '',
        FAIL_COHORT_PAGE: '',
        NON_JSON_COHORT_PAGE_ONCE: '',
        ...env,
      };
      if (env.HEAD_PR_CACHE_DIR) {
        const cacheDir = join(dir, env.HEAD_PR_CACHE_DIR);
        mkdirSync(cacheDir, { recursive: true });
        spawnEnv.HEAD_PR_CACHE_DIR = cacheDir;
        if (env.SEED_HEAD_PR && env.TARGET_HEAD) {
          writeFileSync(
            join(cacheDir, String(env.TARGET_HEAD).toLowerCase()),
            `${env.SEED_HEAD_PR}\n`
          );
        }
      }
      delete spawnEnv.SEED_HEAD_PR;

      const result = await spawnController(scriptPath, spawnEnv);
      let calls = [];
      try {
        calls = readFileSync(join(dir, 'calls.log'), 'utf8')
          .split('\n')
          .filter(Boolean);
      } catch {
        /* no calls */
      }
      const pageStarts = readFileSyncSafe(join(dir, 'pages.log'));
      return { ...result, calls, pageStarts };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  runController.cleanup = () => {
    rmSync(sharedBin, { recursive: true, force: true });
  };

  return runController;
}

export function greenPushReceiptCases({ head, other, listed }) {
  const converted = {
    __typename: 'ConvertToDraftEvent',
    createdAt: '2026-10-13T02:00:00Z',
  };
  function snapshot(times, patch = {}, response = {}) {
    const pr = listed({
      number: 21429,
      timeline: [
        {
          __typename: 'PullRequestCommit',
          commit: { committedDate: '2026-10-13T01:00:00Z' },
        },
        converted,
      ],
    });
    const suites = times.map(created_at => ({
      created_at,
      head_branch: pr.headRefName,
      head_sha: head,
      before: other,
      after: head,
      repository: { full_name: 'JovieInc/Jovie' },
      pull_requests: [
        {
          number: pr.number,
          head: {
            sha: head,
            ref: pr.headRefName,
            repo: { url: 'https://api.github.com/repos/JovieInc/Jovie' },
          },
        },
      ],
      ...patch,
    }));
    return {
      ...pr,
      checkSuites: {
        total_count: suites.length,
        check_suites: suites,
        ...response,
      },
    };
  }
  const newer = '2026-10-13T03:00:00Z';
  const futureCommit = snapshot(['2026-10-13T01:30:00Z']);
  futureCommit.timeline[0].commit.committedDate = '2027-01-01T00:00:00Z';
  return [
    {
      name: 'a future commit clock on an older push',
      pr: futureCommit,
      eligible: false,
    },
    {
      name: 'an older commit actually pushed after conversion',
      pr: snapshot([newer]),
      eligible: true,
    },
    {
      name: 'a later rerun of an older push',
      pr: snapshot(['2026-10-13T01:30:00Z', newer]),
      eligible: false,
    },
    { name: 'missing push receipts', pr: snapshot([]), eligible: false },
    {
      name: 'a partial receipt page',
      pr: snapshot([newer], {}, { total_count: 101 }),
      eligible: false,
    },
    {
      name: 'a malformed receipt count',
      pr: snapshot([newer], {}, { total_count: '1' }),
      eligible: false,
    },
    {
      name: 'a receipt for another branch',
      pr: snapshot([newer], { head_branch: 'another-branch' }),
      eligible: false,
    },
    {
      name: 'a receipt for another PR',
      pr: snapshot([newer], { pull_requests: [] }),
      eligible: false,
    },
    {
      name: 'an unchanged source receipt',
      pr: snapshot([newer], { before: head }),
      eligible: false,
    },
    {
      name: 'an invalid receipt clock',
      pr: snapshot(['not-a-date']),
      eligible: false,
    },
    {
      name: 'a foreign repository receipt',
      pr: snapshot([newer], { repository: { full_name: 'Other/Repo' } }),
      eligible: false,
    },
  ];
}

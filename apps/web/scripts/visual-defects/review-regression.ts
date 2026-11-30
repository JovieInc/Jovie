// api-budget: ai-gateway 3000/hr - Two judge calls plus bounded cost lookups per image, with a 40-image PR cap and one nightly sweep.
// api-budget: linear-requests 600/hr - Nightly metrics and deduplicated defect intake using the shared Linear client.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import {
  type ApiClient,
  createApiClient,
} from '../../../../packages/api-client/client.ts';
import { providerSpec } from '../../../../packages/api-client/contract.ts';
import { hashCredential } from '../../../../packages/api-client/store.ts';
import {
  addLinearIssueComment,
  findLinearLabelId,
  upsertLinearIssueByTitleFingerprint,
} from '../../../../scripts/lib/linear-issue-intake.mjs';
import {
  CHECKLIST_VERSION,
  type DefectFinding,
} from '../../lib/agent-os/visual-defects/checklist.ts';
import {
  reviewWithVisualJury,
  VISUAL_JURY_MODELS,
} from '../../lib/agent-os/visual-defects/visual-jury.ts';
import { providerTransport } from './provider-transport.ts';

const SNAPSHOTS = 'apps/web/tests/e2e/__snapshots__';
const ISSUE_ID = '02c2aadc-df79-4e58-8cbb-ec84639f3700';
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const PR_IMAGE_LIMIT = 40;
const REQUEST_RESERVATION_USD = 0.15;

function gitPaths(...args: string[]): string[] {
  return execFileSync('git', args, { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
}

function pngs(root: string, recursive = true): string[] {
  return readdirSync(root, { recursive, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.png'))
    .map(entry => join(entry.parentPath, entry.name))
    .sort();
}

async function fileFindings(
  findings: Map<string, DefectFinding[]>
): Promise<void> {
  if (![...findings.values()].some(items => items.length)) return;
  const label = await findLinearLabelId({
    name: 'agent-ready',
    apiKey: process.env.LINEAR_API_KEY,
  });
  if (!label.ok || !('id' in label) || typeof label.id !== 'string')
    throw new Error('Linear agent-ready label lookup failed');
  for (const [path, items] of findings) {
    const screen = relative(SNAPSHOTS, path);
    for (const finding of items) {
      const location = finding.bbox
        ?.slice(0, 2)
        .map(value => Math.round(value / 64))
        .join(',');
      const defect =
        location ??
        finding.finding
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();
      const fingerprint = createHash('sha256')
        .update(JSON.stringify([screen, finding.category, defect]))
        .digest('hex')
        .slice(0, 20);
      const result = await upsertLinearIssueByTitleFingerprint({
        fingerprint,
        title: `Visual regression: ${basename(screen)} — ${finding.category} [${fingerprint}]`,
        description: `Screen: \`${screen}\`\n\n${finding.finding}\n\n## Acceptance criteria\n- The visual jury clears this defect on the next scheduled capture.`,
        createLabelIds: [label.id],
        preserveExisting: true,
        reopenTerminal: false,
      });
      if (!result.ok) throw new Error('Linear visual defect intake failed');
    }
  }
}

async function generationCost(
  client: ApiClient,
  id: string
): Promise<number | null> {
  const [host] = providerSpec('ai-gateway').hosts;
  const url = new URL(`https://${host}/v1/generation`);
  url.searchParams.set('id', id);
  for (const wait of [0, 1000, 3000]) {
    if (wait) await delay(wait);
    try {
      const response = await client.request({
        url: url.href,
        priority: 'report',
        maxAttempts: 1,
        timeoutMs: 5000,
      });
      if (response.status === 404 || response.status === 429) continue;
      if (response.status !== 200) return null;
      const { data } = response.json<{
        data?: { gateway_cost?: number; total_cost?: number };
      }>();
      const cost = data?.gateway_cost ?? data?.total_cost;
      if (cost != null && Number.isFinite(Number(cost))) return Number(cost);
    } catch {
      // Accounting may lag inference. Retry without repeating model calls.
    }
  }
  return null;
}

export async function runVisualRegressionReview(
  args: readonly string[]
): Promise<number> {
  const [mode, arg, actuals] = args;
  if (!['pr', 'baseline', 'nightly'].includes(mode))
    throw new Error('Expected pr, baseline or nightly mode');
  const root = process.env.SNAPSHOT_DIR ?? SNAPSHOTS;
  const proofDir = 'apps/web/tests/fixtures/visual-jury/__snapshots__';
  const proof =
    process.env.VISUAL_JURY_PROOF === 'true'
      ? [
          join(proofDir, 'empty-disclosure.png'),
          join(proofDir, 'clean-navigation.png'),
        ]
      : [];
  const refs = mode === 'pr' ? [arg, 'HEAD'] : ['HEAD'];
  const tracked = gitPaths(
    'diff',
    '--name-only',
    '-z',
    '--diff-filter=ACMRT',
    ...refs,
    '--',
    root
  );
  const added =
    mode === 'pr'
      ? []
      : gitPaths('ls-files', '-z', '-o', '--exclude-standard', '--', root);
  const updates = new Set(
    [...tracked, ...added].filter(path => path.endsWith('.png'))
  );
  const captures = mode === 'pr' && actuals ? pngs(actuals, false) : [];
  const paths = [
    ...proof,
    ...(mode === 'nightly' ? pngs(root) : [...captures, ...updates]),
  ];

  const cacheDir = process.env.VISUAL_JURY_CACHE_DIR;
  if (cacheDir) mkdirSync(cacheDir, { recursive: true });
  const verdicts = new Map<string, Promise<DefectFinding[]>>();
  const findings = new Map<string, DefectFinding[]>();
  const timings: number[] = [];
  const usage: { cost: number | null; id?: string }[] = [];
  const run = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
  let skipped = 0;
  let cached = 0;
  let calls = 0;
  const key = process.env.AI_GATEWAY_API_KEY;
  const liveLimit = mode === 'pr' ? PR_IMAGE_LIMIT : paths.length;
  const client = key
    ? createApiClient({
        provider: 'ai-gateway',
        credential: hashCredential('ai-gateway', key),
        authorize: headers => {
          headers.set('authorization', `Bearer ${key}`);
        },
        dailySpendCapUsd:
          Math.max(1, liveLimit) *
          VISUAL_JURY_MODELS.length *
          REQUEST_RESERVATION_USD,
      })
    : undefined;
  const gatewayFetch: typeof fetch = async (url, options) => {
    if (!client) throw new Error('AI Gateway is unavailable');
    const response = await client.request({
      url: String(url),
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof options?.body === 'string' ? options.body : undefined,
      signal: options?.signal ?? undefined,
      maxAttempts: 1,
      timeoutMs: 60_000,
      priceUsd: REQUEST_RESERVATION_USD,
    });
    if (response.status === 200) {
      const completion = response.json<{
        id?: string;
        usage?: { cost?: number };
        providerMetadata?: {
          gateway?: { gatewayCost?: string; generationId?: string };
        };
      }>();
      const metadata = completion.providerMetadata?.gateway;
      const raw = metadata?.gatewayCost ?? completion.usage?.cost;
      usage.push({
        cost: raw == null || !Number.isFinite(Number(raw)) ? null : Number(raw),
        id: metadata?.generationId ?? completion.id,
      });
    }
    return new Response(response.text, {
      status: response.status,
      headers: response.headers,
    });
  };
  const transport = providerTransport(
    { AI_GATEWAY_API_KEY: key, GATEWAY_VISION_MAX_TOKENS: '4096' },
    gatewayFetch
  );

  const queue = paths
    .map(path => {
      const bytes = readFileSync(path);
      if (!bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
        throw new Error(`Expected hydrated PNG: ${path}`);
      }
      const key = createHash('sha256')
        .update(JSON.stringify([CHECKLIST_VERSION, VISUAL_JURY_MODELS, 1]))
        .update(bytes)
        .digest('hex');
      return { path, key };
    })
    .entries();

  const workers = Array.from({ length: mode === 'pr' ? 4 : 8 }, async () => {
    for (const [, { path, key }] of queue) {
      let pending = verdicts.get(key);
      if (pending) cached++;
      if (!pending) {
        const cacheFile = cacheDir ? join(cacheDir, `${key}.json`) : undefined;
        if (cacheFile && mode === 'pr') {
          try {
            pending = Promise.resolve(
              JSON.parse(readFileSync(cacheFile, 'utf8')) as DefectFinding[]
            );
            cached++;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
          }
        }
        if (!pending) {
          if (mode === 'pr' && calls >= PR_IMAGE_LIMIT) {
            skipped++;
            continue;
          }
          calls++;
          const enteredAt = new Date();
          let completed = false;
          pending = reviewWithVisualJury(path, transport)
            .then(result => {
              completed = true;
              timings.push(Date.now() - enteredAt.getTime());
              if (cacheFile) writeFileSync(cacheFile, JSON.stringify(result));
              return result;
            })
            .finally(() => {
              const exitedAt = new Date();
              const eventsPath = process.env.VISUAL_JURY_STAGE_EVENTS;
              if (eventsPath) {
                const event = {
                  schema: 'jovie-stage-event/v1',
                  entityType: 'visual-jury',
                  entityId: `${process.env.GITHUB_RUN_ID}:${process.env.GITHUB_RUN_ATTEMPT}:${key}`,
                  exitedAt: exitedAt.toISOString(),
                  actor: 'visual-regression',
                  outcome: completed ? 'completed' : 'failed',
                  sourceReceipt: run,
                };
                appendFileSync(
                  eventsPath,
                  [
                    {
                      ...event,
                      stage: 'image-review',
                      enteredAt: enteredAt.toISOString(),
                    },
                    { ...event, stage: 'finished', enteredAt: event.exitedAt },
                  ]
                    .map(row => JSON.stringify(row))
                    .join('\n') + '\n'
                );
              }
            });
        }
        verdicts.set(key, pending);
      }
      findings.set(path, await pending);
    }
  });
  const settled = await Promise.allSettled(workers);
  const failed = settled.find(result => result.status === 'rejected');
  const blocked = [...findings].filter(
    ([path, items]) => !proof.includes(path) && items.length > 0
  );
  const pendingCosts = usage
    .filter(entry => entry.cost === null && entry.id)
    .values();
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (const entry of pendingCosts) {
        if (entry.id && client)
          entry.cost = await generationCost(client, entry.id);
      }
    })
  );
  const costs = usage.map(entry => entry.cost);
  const sorted = timings.sort((a, b) => a - b);
  const p50 = sorted.length
    ? `${Math.round(sorted[Math.ceil(sorted.length / 2) - 1])} ms`
    : 'n/a';
  const totalCost = costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0);
  const cost =
    costs.length === calls * 2 && costs.every(value => value !== null)
      ? `${totalCost.toFixed(6)} USD`
      : `unavailable (known spend ${totalCost.toFixed(6)} USD)`;
  const summary = `Visual jury reviewed ${findings.size} of ${paths.length} images (${calls} live, ${cached} cached, ${skipped} over cap), blocked ${blocked.length}. Gateway cost ${cost}. Image review p50 ${p50}.`;
  console.log(summary);
  const details = blocked.map(
    ([path, items]) =>
      `- ${path}: ${items.map(item => item.finding).join(' | ')}`
  );
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      [summary, '', ...details, ''].join('\n')
    );
  }
  const [broken, clean] = proof.map(path => findings.get(path));
  const proofPassed =
    broken?.some(finding => finding.category === 'affordance-no-behavior') &&
    clean?.length === 0;
  const proofSummary = proofPassed
    ? 'Fixture proof passed. The empty disclosure blocked and clean navigation passed.'
    : 'Fixture proof failed. Expected the empty disclosure to block and clean navigation to pass.';
  if (proof.length) {
    console.log(proofSummary);
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${proofSummary}\n`);
  }
  if (mode === 'nightly') {
    const result = await addLinearIssueComment({
      issueId: ISSUE_ID,
      body: `${summary}\n\n${proofSummary}\n\n[Workflow run](${run})`,
    });
    if (!result.ok) throw new Error('Linear jury metrics comment failed');
    await fileFindings(new Map(blocked));
  }
  if (failed) throw failed.reason;
  if (proof.length && !proofPassed) throw new Error(proofSummary);

  for (const [path] of blocked) {
    if (mode === 'pr' || !updates.has(path)) continue;
    if (added.includes(path)) {
      rmSync(path);
    } else {
      execFileSync(
        'git',
        ['restore', '--source=HEAD', '--worktree', '--', path],
        {
          env: { ...process.env, GIT_LFS_SKIP_SMUDGE: '1' },
        }
      );
    }
  }
  if (mode === 'pr' && blocked.length) {
    console.error(details.join('\n'));
    return 1;
  }
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runVisualRegressionReview(process.argv.slice(2)).then(
    code => {
      process.exitCode = code;
    },
    error => {
      console.error(
        error instanceof Error ? error.message : 'Visual jury failed'
      );
      process.exitCode = 1;
    }
  );
}

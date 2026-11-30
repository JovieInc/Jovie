import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { VISUAL_JURY_MODELS } from '@/lib/agent-os/visual-defects/visual-jury.ts';
import { runVisualRegressionReview } from '@/scripts/visual-defects/review-regression.ts';
import {
  addLinearIssueComment,
  findLinearLabelId,
  upsertLinearIssueByTitleFingerprint,
} from '../../../../../../scripts/lib/linear-issue-intake.mjs';

vi.mock('node:child_process', { spy: true });
vi.mock('../../../../../../scripts/lib/linear-issue-intake.mjs', () => ({
  addLinearIssueComment: vi.fn(),
  findLinearLabelId: vi.fn(),
  upsertLinearIssueByTitleFingerprint: vi.fn(),
}));

const fixtures = new URL(
  '../../../fixtures/visual-jury/__snapshots__/',
  import.meta.url
);
const brokenImage = readFileSync(new URL('empty-disclosure.png', fixtures));
const cleanImage = readFileSync(new URL('clean-navigation.png', fixtures));
const problem = {
  category: 'affordance-no-behavior',
  finding: 'Customers shows a disclosure with no children',
  severity: 'high',
  confidence: 0.95,
  bbox: [20, 116, 499, 84],
};
let root: string;
let snapshots: string;
let clean: string;
let broken: string;
let summary: string;
let events: string;

function gitChanges(tracked: string[], untracked: string[] = []) {
  vi.mocked(execFileSync).mockImplementation(((_command, args: string[]) => {
    if (args[0] === 'diff') return tracked.join('\0');
    if (args[0] === 'ls-files') return untracked.join('\0');
    if (args[0] === 'restore') {
      copyFileSync(new URL('clean-navigation.png', fixtures), args.at(-1)!);
      return '';
    }
    throw new Error(`Unexpected Git command: ${args[0]}`);
  }) as typeof execFileSync);
}

function gateway({ deferredCost = false, status = 200 } = {}) {
  const calls: string[] = [];
  const request = vi.fn<typeof fetch>(async (input, options) => {
    const path = new URL(String(input)).pathname;
    if (path === '/v1/generation') {
      return Response.json({ data: { gateway_cost: 0.003 } });
    }
    expect(path).toBe('/v1/chat/completions');
    if (status !== 200) return new Response('error', { status });
    const body = JSON.parse(String(options?.body));
    calls.push(body.model);
    const image = Buffer.from(
      body.messages[0].content[0].image_url.url.split(',')[1],
      'base64'
    );
    const findings = image.equals(brokenImage) ? [problem] : [];
    return Response.json({
      id: body.model,
      choices: [{ message: { content: JSON.stringify({ findings }) } }],
      usage: deferredCost ? {} : { cost: 0.003 },
    });
  });
  vi.stubGlobal('fetch', request);
  return { calls, request };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'visual-regression-review-'));
  snapshots = join(root, 'snapshots');
  mkdirSync(snapshots);
  clean = join(snapshots, 'clean.png');
  broken = join(snapshots, 'broken.png');
  summary = join(root, 'summary.md');
  events = join(root, 'events.ndjson');
  copyFileSync(new URL('clean-navigation.png', fixtures), clean);
  copyFileSync(new URL('empty-disclosure.png', fixtures), broken);
  vi.stubEnv('AI_GATEWAY_API_KEY', 'mock-gateway-test');
  vi.stubEnv('LINEAR_API_KEY', 'mock-linear-test');
  vi.stubEnv('SNAPSHOT_DIR', snapshots);
  vi.stubEnv('LANES_STATE', join(root, 'ledger'));
  vi.stubEnv('GITHUB_STEP_SUMMARY', summary);
  vi.stubEnv('VISUAL_JURY_STAGE_EVENTS', events);
  vi.stubEnv('VISUAL_JURY_PROOF', '');
  vi.stubEnv('VISUAL_JURY_CACHE_DIR', '');
  gitChanges([]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  rmSync(root, { recursive: true, force: true });
});

it('blocks changed PNGs on a PR and reuses their verdicts on the next run', async () => {
  vi.stubEnv('VISUAL_JURY_CACHE_DIR', join(root, 'cache'));
  gitChanges([clean, broken]);
  const { calls, request } = gateway({ deferredCost: true });

  await expect(runVisualRegressionReview(['pr', 'base'])).resolves.toBe(1);
  expect(calls.sort()).toEqual(
    [...VISUAL_JURY_MODELS, ...VISUAL_JURY_MODELS].sort()
  );
  expect(
    request.mock.calls.some(([url]) => String(url).includes('/v1/generation?'))
  ).toBe(true);
  expect(readFileSync(summary, 'utf8')).toContain('Gateway cost 0.012000 USD');
  expect(readFileSync(events, 'utf8').trim().split('\n')).toHaveLength(4);

  request.mockClear();
  await expect(runVisualRegressionReview(['pr', 'base'])).resolves.toBe(1);
  expect(request).not.toHaveBeenCalled();
  expect(readFileSync(summary, 'utf8')).toContain('0 live, 2 cached');
});

it('restores rejected tracked baselines, removes rejected new files, and leaves clean updates in place', async () => {
  const added = join(snapshots, 'new.png');
  copyFileSync(broken, added);
  gitChanges([clean, broken], [added]);
  const { calls } = gateway();

  await expect(runVisualRegressionReview(['baseline'])).resolves.toBe(0);
  expect(calls).toHaveLength(4);
  expect(readFileSync(broken)).toEqual(cleanImage);
  expect(readFileSync(clean)).toEqual(cleanImage);
  expect(() => readFileSync(added)).toThrow(/ENOENT/);
});

it('reviews the full nightly inventory and files a fingerprinted, labeled defect', async () => {
  gateway();
  vi.mocked(addLinearIssueComment).mockResolvedValue({
    ok: true,
    id: 'comment',
  });
  vi.mocked(findLinearLabelId).mockResolvedValue({
    ok: true,
    id: 'ready-label',
  });
  vi.mocked(upsertLinearIssueByTitleFingerprint).mockResolvedValue({
    ok: true,
    action: 'created',
    id: 'issue',
    identifier: 'JOV-test',
    url: null,
  });

  await expect(runVisualRegressionReview(['nightly'])).resolves.toBe(0);
  expect(addLinearIssueComment).toHaveBeenCalledWith(
    expect.objectContaining({
      body: expect.stringMatching(
        /Gateway cost 0\.012000 USD\. Image review p50 \d+ ms/
      ),
    })
  );
  expect(findLinearLabelId).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'agent-ready' })
  );
  expect(upsertLinearIssueByTitleFingerprint).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      title: expect.stringContaining('broken.png'),
      fingerprint: expect.stringMatching(/^[0-9a-f]{20}$/),
      createLabelIds: ['ready-label'],
      preserveExisting: true,
    })
  );
});

it('fails closed on an unavailable judge and preserves the candidate for retry', async () => {
  gitChanges([broken]);
  gateway({ status: 403 });
  await expect(runVisualRegressionReview(['baseline'])).rejects.toThrow(
    /http_403/
  );
  expect(readFileSync(broken)).toEqual(brokenImage);
});

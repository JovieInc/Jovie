import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  JOVIE_TEAM_ID,
  upsertLinearIssueByTitleFingerprint,
} from '../../../scripts/lib/linear-issue-intake.mjs';
import { approvedFlow } from './flow-storyboard.mts';
import {
  publish,
  UPLOAD_BATCH,
  UPLOAD_WINDOW_MS,
} from './publish-flow-storyboard.mjs';

vi.mock('../../../scripts/lib/linear-issue-intake.mjs', () => ({
  JOVIE_TEAM_ID: 'fixture-team',
  remediationTriggersEnabled: () => true,
  upsertLinearIssueByTitleFingerprint: vi.fn(async () => ({ ok: true })),
}));

const sha = 'a'.repeat(40);
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC',
  'base64'
);
let root: string;
let shared: boolean;
let publicImage: boolean;
let content: string;
let limited: boolean;
let uploads: number;

async function transport(_url: string, init: RequestInit) {
  if (init.method === 'PUT') return new Response();
  if (init.method === 'GET')
    return new Response(null, { status: publicImage ? 200 : 403 });
  const { query, variables } = JSON.parse(String(init.body));
  if (query.includes('StoryboardDestination')) {
    return Response.json({
      data: {
        document: {
          isWorkspaceLevel: false,
          issue: {
            identifier: 'JOV-17335',
            team: { id: JOVIE_TEAM_ID },
            sharedAccess: { isShared: shared },
          },
        },
      },
    });
  }
  if (query.includes('fileUpload')) {
    if (limited) return new Response('{}', { status: 429 });
    uploads += 1;
    return Response.json({
      data: {
        fileUpload: {
          success: true,
          uploadFile: {
            uploadUrl: 'https://fixture.invalid/put',
            assetUrl: 'https://fixture.invalid/image',
          },
        },
      },
    });
  }
  content = variables.content;
  return Response.json({ data: { documentUpdate: { success: true } } });
}

function run(
  expected = sha,
  wait: (ms: number) => Promise<void> = async () => {}
) {
  return publish(
    {
      RUNNER_TEMP: root,
      EXPECTED_COMMIT_SHA: expected,
      LINEAR_API_KEY: 'fixture',
      // A refused call leaves a cooldown on disk; keep it in this test.
      LINEAR_COOLDOWN_STATE_DIR: root,
      LINEAR_COOLDOWN_FALLBACK_DIR: root,
    },
    transport,
    wait
  );
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'storyboard-'));
  const dir = join(root, 'signup-storyboard');
  mkdirSync(dir);
  const frames = [{ ...approvedFlow.at(-1), screen: 'upgrade' }];
  writeFileSync(join(dir, 'report.json'), JSON.stringify({ sha, frames }));
  writeFileSync(join(dir, '0.png'), PNG);
  shared = false;
  publicImage = false;
  limited = false;
  uploads = 0;
  content = '';
});

afterEach(() => {
  rmSync(root, { recursive: true });
  vi.clearAllMocks();
});

it('publishes the privately verified frame and files only the stale branch', async () => {
  await run();
  expect(content).toContain('returning-paid-mobile: stale');
  expect(content).toContain(
    '![returning-paid-mobile](https://fixture.invalid/image)'
  );
  expect(upsertLinearIssueByTitleFingerprint).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ fingerprint: 'storyboard-returning-paid-mobile' })
  );
});

it('refuses the wrong deployment, shared issue or anonymously readable upload', async () => {
  await expect(run('b'.repeat(40))).rejects.toThrow(
    'Invalid storyboard receipt'
  );
  shared = true;
  await expect(run()).rejects.toThrow('Unverified storyboard destination');
  shared = false;
  publicImage = true;
  await expect(run()).rejects.toThrow('Private storyboard upload failed');
  expect(content).toBe('');
  expect(upsertLinearIssueByTitleFingerprint).not.toHaveBeenCalled();
});

it('names the frame and the reason when an upload is refused', async () => {
  limited = true;
  await expect(run()).rejects.toThrow(
    'Private storyboard upload failed: shots_upload_sign_429 on frame 1 of 1'
  );
  expect(content).toBe('');
});

it('pauses between batches so a full storyboard stays under the upload limit', async () => {
  const dir = join(root, 'signup-storyboard');
  const frames = [...approvedFlow, ...approvedFlow].slice(0, UPLOAD_BATCH + 1);
  writeFileSync(join(dir, 'report.json'), JSON.stringify({ sha, frames }));
  for (const index of frames.keys())
    writeFileSync(join(dir, `${index}.png`), PNG);
  const pauses: number[] = [];
  await run(sha, async (ms = 0) => {
    expect(uploads).toBe(UPLOAD_BATCH);
    pauses.push(ms);
  });
  expect(pauses).toHaveLength(1);
  expect(pauses[0]).toBeGreaterThan(0);
  expect(pauses[0]).toBeLessThanOrEqual(UPLOAD_WINDOW_MS);
  expect(uploads).toBe(frames.length);
  expect(content).toContain(`## ${frames.length}. `);
});

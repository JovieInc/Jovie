import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  JOVIE_TEAM_ID,
  upsertLinearIssueByTitleFingerprint,
} from '../../../scripts/lib/linear-issue-intake.mjs';
import { approvedFlow } from './flow-storyboard.mts';
import { pairFrames, publish } from './publish-flow-storyboard.mjs';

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
let sizes: Set<string>;

async function transport(_url: string, init: RequestInit) {
  if (init.method === 'PUT') {
    const png = Buffer.from(await new Response(init.body).arrayBuffer());
    sizes.add(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`);
    return new Response();
  }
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

function run(expected = sha) {
  return publish(
    {
      RUNNER_TEMP: root,
      EXPECTED_COMMIT_SHA: expected,
      LINEAR_API_KEY: 'fixture',
      // A refused call leaves a cooldown on disk; keep it in this test.
      LINEAR_COOLDOWN_STATE_DIR: root,
      LINEAR_COOLDOWN_FALLBACK_DIR: root,
    },
    transport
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
  sizes = new Set();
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
    'Private storyboard upload failed: shots_upload_sign_429 on picture 1 of 1'
  );
  expect(content).toBe('');
});

it('saves a full storyboard in four uploads, four screens to a picture', async () => {
  const dir = join(root, 'signup-storyboard');
  writeFileSync(
    join(dir, 'report.json'),
    JSON.stringify({ sha, frames: approvedFlow })
  );
  for (const index of approvedFlow.keys())
    writeFileSync(join(dir, `${index}.png`), PNG);
  await run();
  expect(uploads).toBe(4);
  expect(sizes).toEqual(new Set(['26x76']));
  expect(content).toContain('returning-free, first-paid, returning-signin');
});

it('keeps a screen whose other size is missing or out of order', () => {
  const ids = ['landing', 'signup', 'signup-mobile', 'signup-mobile'];
  expect(pairFrames(ids.map(id => ({ id })))).toEqual([[0], [1, 2], [3]]);
});

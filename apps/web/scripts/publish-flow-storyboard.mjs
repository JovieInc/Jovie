import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import {
  assertNotPubliclyReadable,
  uploadPng,
} from '../../../scripts/admin-page-shots-publish.mjs';
import { linearRequest } from '../../../scripts/lib/linear-cooldown.mjs';
import {
  JOVIE_TEAM_ID,
  remediationTriggersEnabled,
  upsertLinearIssueByTitleFingerprint,
} from '../../../scripts/lib/linear-issue-intake.mjs';
import { validPlaywrightPng } from '../../../scripts/lib/playwright-png.mjs';
import { approvedFlow, diffFlow } from './flow-storyboard.mts';

const documentId = '6c77bfa7-e1a5-4ed7-90d9-d619ea4dd6fe';
const documentUrl =
  'https://linear.app/jovie/document/signup-to-first-paid-plan-golden-path-storyboard-3a8da136e71d';

// Linear's upload allowance is shared with every other job on this key: runs
// were refused at picture 31, 13 and then 6, and one refusal loses the whole
// document. Four screens to a picture makes a full storyboard four uploads.
const SCREENS_PER_PICTURE = 4;
const GAP = 24;

/**
 * Each screen's computer picture with its phone one.
 * @param {readonly { id: string }[]} frames
 * @returns {number[][]} frame positions, one row per screen
 */
export function pairFrames(frames) {
  /** @type {number[][]} */
  const pairs = [];
  for (const [index, { id }] of frames.entries()) {
    const last = pairs.at(-1);
    if (last?.length === 1 && id === `${frames[last[0]].id}-mobile`)
      last.push(index);
    else pairs.push([index]);
  }
  return pairs;
}

/** @param {readonly (readonly Buffer[])[]} rows */
async function stack(rows) {
  const layers = [];
  let width = 1;
  let top = 0;
  for (const row of rows) {
    let left = 0;
    let tallest = 0;
    for (const input of row) {
      const size = await sharp(input).metadata();
      layers.push({ input, left, top });
      left += size.width + GAP;
      tallest = Math.max(tallest, size.height);
    }
    width = Math.max(width, left - GAP);
    top += tallest + GAP;
  }
  return sharp({
    create: { width, height: top - GAP, channels: 4, background: '#808080' },
  })
    .composite(layers)
    .png()
    .toBuffer();
}

/** Its message holds fixed words only, so the run log may show it. */
export class StoryboardError extends Error {}

/**
 * @param {Record<string, string | undefined>} env
 * @param {(url: string, init: RequestInit) => Promise<Response>} fetchImpl
 */
export async function publish(env, fetchImpl) {
  const dir = join(env.RUNNER_TEMP, 'signup-storyboard');
  const { sha, frames } = JSON.parse(
    readFileSync(join(dir, 'report.json'), 'utf8')
  );
  if (
    !/^[0-9a-f]{40}$/.test(sha) ||
    sha !== env.EXPECTED_COMMIT_SHA ||
    !frames.length ||
    frames.length > 2 * approvedFlow.length ||
    frames.some(frame => !/^[a-z0-9-]{1,64}$/.test(frame.id))
  ) {
    throw new StoryboardError('Invalid storyboard receipt');
  }
  const ctx = { apiKey: env.LINEAR_API_KEY, env, fetchImpl };
  const destination = await linearRequest({
    key: ctx.apiKey,
    env,
    fetchImpl,
    query: `query StoryboardDestination($id: String!) {
      document(id: $id) {
        isWorkspaceLevel
        issue { identifier team { id } sharedAccess { isShared } }
      }
    }`,
    variables: { id: documentId },
  });
  const doc = destination.data?.data?.document;
  if (
    !destination.ok ||
    doc?.isWorkspaceLevel !== false ||
    doc.issue?.identifier !== 'JOV-17335' ||
    doc.issue.team?.id !== JOVIE_TEAM_ID ||
    doc.issue.sharedAccess?.isShared !== false
  )
    throw new StoryboardError(
      `Unverified storyboard destination: ${destination.reason ?? 'not_private'}`
    );
  const findings = diffFlow(frames);
  const lines = [
    `Preview \`${sha.slice(0, 12)}\` · ${frames.length} frames · advisory`,
    ...findings.map(f => `- ${f.id}: ${f.kind}${f.known ? ' (baseline)' : ''}`),
  ];
  const screens = pairFrames(frames);
  const total = Math.ceil(screens.length / SCREENS_PER_PICTURE);
  for (let picture = 0; picture < total; picture += 1) {
    const start = picture * SCREENS_PER_PICTURE;
    const rows = screens.slice(start, start + SCREENS_PER_PICTURE);
    const images = rows.map(row =>
      row.map(index => readFileSync(join(dir, `${index}.png`)))
    );
    if (!images.flat().every(validPlaywrightPng))
      throw new StoryboardError('Invalid storyboard image');
    const names = rows.map(row => frames[row[0]].id).join(', ');
    const shot = await uploadPng(ctx, {
      name: `storyboard-${picture + 1}.png`,
      bytes: await stack(images),
    });
    const check = shot.ok
      ? await assertNotPubliclyReadable(shot.assetUrl, fetchImpl)
      : shot;
    if (!check.ok) {
      throw new StoryboardError(
        `Private storyboard upload failed: ${check.reason} on picture ${picture + 1} of ${total}`
      );
    }
    lines.push(`## ${names}`, `![${names}](${shot.assetUrl})`);
  }
  const result = await linearRequest({
    key: ctx.apiKey,
    env,
    fetchImpl,
    query: `mutation UpdateStoryboard($id: String!, $content: String!) {
      documentUpdate(id: $id, input: {content: $content}) { success }
    }`,
    variables: { id: documentId, content: lines.join('\n\n') },
  });
  if (!result.ok || !result.data?.data?.documentUpdate?.success)
    throw new StoryboardError(
      `Storyboard update failed: ${result.reason ?? 'refused'}`
    );
  if (!remediationTriggersEnabled(env)) return;
  for (const { id, kind, known } of findings) {
    if (known || kind !== 'stale') continue;
    const fingerprint = `storyboard-${id}`;
    const fix = await upsertLinearIssueByTitleFingerprint({
      fingerprint,
      labelKey: fingerprint,
      apiKey: ctx.apiKey,
      fetchImpl,
      title: `Fix stale ${id} screen in signup to paid`,
      description: `The ${id} branch did not match its approved route or visible screen at ${sha}. Compare the [captured storyboard](${documentUrl}) with apps/web/scripts/flow-storyboard.mts. Restore this branch and verify it on both viewports. Refs JOV-17335.`,
      priority: 2,
      createStateName: 'Todo',
      preserveOpenState: true,
    });
    if (!fix.ok)
      throw new StoryboardError(`Storyboard intake failed: ${fix.reason}`);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await publish(process.env, fetch);
  } catch (error) {
    const why =
      error instanceof StoryboardError ? error.message : 'unexpected error';
    console.warn(
      `::warning::Private storyboard publication or intake incomplete. ${why}`
    );
    process.exitCode = 1;
  }
}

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

/**
 * One picture per screen, computer beside phone. Linear refuses about the 31st
 * upload however they are paced, and one refusal loses the whole document.
 * @param {readonly { id: string }[]} frames
 * @returns {number[][]} frame positions that share a picture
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

/** @param {readonly Buffer[]} images */
async function sideBySide(images) {
  if (images.length === 1) return images[0];
  const gap = 24;
  let left = 0;
  let height = 1;
  const layers = [];
  for (const input of images) {
    const size = await sharp(input).metadata();
    layers.push({ input, left, top: 0 });
    left += size.width + gap;
    height = Math.max(height, size.height);
  }
  return sharp({
    create: { width: left - gap, height, channels: 4, background: '#808080' },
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
  const pairs = pairFrames(frames);
  for (const [position, pair] of pairs.entries()) {
    const images = pair.map(index => readFileSync(join(dir, `${index}.png`)));
    if (!images.every(validPlaywrightPng))
      throw new StoryboardError('Invalid storyboard image');
    const { id } = frames[pair[0]];
    const shot = await uploadPng(ctx, {
      name: `${id}.png`,
      bytes: await sideBySide(images),
    });
    const check = shot.ok
      ? await assertNotPubliclyReadable(shot.assetUrl, fetchImpl)
      : shot;
    if (!check.ok) {
      throw new StoryboardError(
        `Private storyboard upload failed: ${check.reason} on picture ${position + 1} of ${pairs.length}`
      );
    }
    lines.push(`## ${position + 1}. ${id}`, `![${id}](${shot.assetUrl})`);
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

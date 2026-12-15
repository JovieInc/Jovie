import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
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
    throw new Error('Invalid storyboard receipt');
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
    throw new Error('Unverified storyboard destination');
  const findings = diffFlow(frames);
  const lines = [
    `Preview \`${sha.slice(0, 12)}\` · ${frames.length} frames · advisory`,
    ...findings.map(f => `- ${f.id}: ${f.kind}${f.known ? ' (baseline)' : ''}`),
  ];
  for (const [index, { id }] of frames.entries()) {
    const bytes = readFileSync(join(dir, `${index}.png`));
    if (!validPlaywrightPng(bytes)) throw new Error('Invalid storyboard image');
    const shot = await uploadPng(ctx, { name: `${id}.png`, bytes });
    if (
      !shot.ok ||
      !(await assertNotPubliclyReadable(shot.assetUrl, fetchImpl)).ok
    ) {
      throw new Error('Private storyboard upload failed');
    }
    lines.push(`## ${index + 1}. ${id}`, `![${id}](${shot.assetUrl})`);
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
    throw new Error('Storyboard update failed');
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
    if (!fix.ok) throw new Error('Storyboard intake failed');
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await publish(process.env, fetch);
  } catch {
    console.warn(
      '::warning::Private storyboard publication or intake incomplete'
    );
    process.exitCode = 1;
  }
}

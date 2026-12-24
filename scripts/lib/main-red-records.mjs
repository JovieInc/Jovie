// Where the main-red ejector keeps its records (JOV-16268). GitHub Issues is off for
// this repository, so an incident or intake filed there returned HTTP 410: the record
// was lost and the run went red even when the queue action worked. Both live in Linear.
//
// An intake is work: it goes through the shared intake helper, which labels it for a fix
// lane. An incident is a record: it carries no lane label, and RECORD_ONLY keeps Backlog
// admission (binding_refill.py HOLD_TEXT) from promoting "queue head stuck" as a job.
import { createHash } from 'node:crypto';
import {
  addLinearIssueComment,
  attachEvidenceToOpenIssue,
  findLinearLabelId,
  JOVIE_TEAM_ID,
  linearGraphql,
  upsertLinearIssueByTitleFingerprint,
} from './linear-issue-intake.mjs';
import {
  marker,
  SUPERSEDING_FAMILIES,
  supersededIncidents,
} from './main-red-eject.mjs';
import { repairLabelIds } from './queue-critical-repairs.mjs';

const INCIDENT_TAG = 'main-red-incident:';
const TAG_IN_TITLE = /\(main-red-incident:([^()\s]+)\)$/;
const RECORD_ONLY =
  'This is a record, not a job: it stays in Backlog until it is closed.';
/** Titles the queue-ejection ledger counts: one incident per ejected or stuck queue head. */
const HEAD_INCIDENT_TITLE = 'queue head #';

/** Incident key as one title token. Check keys hold paths and spaces, so those are hashed. */
export function incidentTag(key) {
  if (/^[a-z-]+(?::\d+)?$/.test(key)) return key;
  const digest = createHash('sha256').update(key).digest('hex').slice(0, 20);
  return `${key.split(':')[0]}:${digest}`;
}

async function linear(query, variables, caller, env) {
  const result = await linearGraphql(
    { query, variables, apiKey: env.LINEAR_API_KEY },
    caller
  );
  if (!result.ok) throw new Error(`Linear: ${result.reason}`);
  return result.data;
}

/**
 * Record one incident: one open issue per key, a repeat is a comment on it. A newer
 * alert in a superseding family closes the older ones; a failed close only warns.
 * @returns {Promise<string>} the Linear identifier
 */
export async function writeIncident({ key, title, body, env = process.env }) {
  const tag = incidentTag(key);
  const family = SUPERSEDING_FAMILIES.find(f => tag.startsWith(f));
  const data = await linear(
    `query FindOpenIncidents($team: String!, $filter: IssueFilter!) {
      team(id: $team) { states { nodes { id name type } } }
      issues(filter: $filter, first: 100) { nodes { id identifier title } }
    }`,
    {
      team: JOVIE_TEAM_ID,
      filter: {
        team: { id: { eq: JOVIE_TEAM_ID } },
        state: { type: { nin: ['completed', 'canceled'] } },
        title: { contains: `${INCIDENT_TAG}${family ?? `${tag})`}` },
      },
    },
    'linear_incident_search',
    env
  );
  const states = data?.team?.states?.nodes ?? [];
  const found = (data?.issues?.nodes ?? []).map(issue => ({
    ...issue,
    tag: TAG_IN_TITLE.exec(issue.title)?.[1],
    body: marker({ key: TAG_IN_TITLE.exec(issue.title)?.[1] }),
  }));
  const done = states.find(s => s.type === 'completed')?.id;
  for (const { id } of supersededIncidents(found, tag))
    await linear(
      `mutation CloseStaleIncident($id: String!, $done: String!) {
        issueUpdate(id: $id, input: { stateId: $done }) { success }
      }`,
      { id, done },
      'linear_incident_close',
      env
    ).catch(error =>
      console.error(`::warning::stale incident close failed: ${error.message}`)
    );

  const existing = found.find(issue => issue.tag === tag);
  if (existing) {
    const posted = await addLinearIssueComment({
      issueId: existing.id,
      body,
      apiKey: env.LINEAR_API_KEY,
    });
    if (!posted.ok) throw new Error(`Linear: ${posted.reason}`);
    return existing.identifier;
  }
  const suffix = ` (${INCIDENT_TAG}${tag})`;
  const created = await linear(
    `mutation CreateIncident($input: IssueCreateInput!) {
      issueCreate(input: $input) { success issue { identifier } }
    }`,
    {
      input: {
        teamId: JOVIE_TEAM_ID,
        title: `${title.slice(0, 250 - suffix.length)}${suffix}`,
        description: `${body}\n\nIncident key: \`${key}\`. Recorded by Main Red Eject; repeats are added as comments. ${RECORD_ONLY}`,
        priority: 2,
        stateId: states.find(s => s.name === 'Backlog')?.id,
      },
    },
    'linear_incident_create',
    env
  );
  if (!created?.issueCreate?.success)
    throw new Error('Linear: linear_incident_create_unsuccessful');
  return created.issueCreate.issue.identifier;
}

/**
 * File the fix-lane intake: one issue per fingerprint. New evidence is a comment on the
 * open issue, so a lane's notes survive; a closed issue is reopened.
 * @param {{fingerprint: string, title: string, body: string}} intake
 * @param {number | undefined} run newest failing merge-group run, the evidence identity
 */
export async function writeIntake(intake, run, env = process.env) {
  const { fingerprint, title, body } = intake;
  const apiKey = env.LINEAR_API_KEY;
  const evidenceMarker = `<!-- main-red-evidence:${run} -->`;
  let result = await attachEvidenceToOpenIssue({
    fingerprint,
    evidenceMarker,
    body: `${evidenceMarker}\n${body}`,
    apiKey,
  });
  if (result.ok && result.action === 'none') {
    const ws = await findLinearLabelId({
      name: 'ws:ci',
      apiKey,
      fetchImpl: fetch,
    });
    result = await upsertLinearIssueByTitleFingerprint({
      fingerprint,
      title,
      description: body,
      createStateName: 'Todo',
      createLabelIds: ws.ok ? [ws.id] : [],
      keepLabelIds: await repairLabelIds({ fingerprint, apiKey }),
      reopenTerminal: true,
      apiKey,
    });
  }
  if (!result.ok) throw new Error(`Linear: ${result.reason}`);
  return {
    issue: result.identifier ?? result.id,
    created: result.action === 'created',
  };
}

/** Queue-head incidents recorded since `sinceIso`, open or closed. Read-only. */
export async function countHeadIncidents(sinceIso, env = process.env) {
  const data = await linear(
    `query CountHeadIncidents($filter: IssueFilter!) {
      issues(filter: $filter, first: 100) { nodes { title } }
    }`,
    {
      filter: {
        team: { id: { eq: JOVIE_TEAM_ID } },
        createdAt: { gte: sinceIso },
        and: [
          { title: { contains: INCIDENT_TAG } },
          { title: { contains: HEAD_INCIDENT_TITLE } },
        ],
      },
    },
    'linear_incident_count',
    env
  );
  return data.issues.nodes.length;
}

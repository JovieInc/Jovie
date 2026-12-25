import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';

const STATES = [
  { id: 'state-backlog', name: 'Backlog', type: 'backlog' },
  { id: 'state-done', name: 'Done', type: 'completed' },
];
const labelNode = id => ({ id, name: id.replace('label:', '') });

/**
 * In-memory Linear behind global fetch, answering by GraphQL operation name.
 * `down` makes every request fail; `calls` lists the operations that ran.
 */
export function stubLinear() {
  const linear = { issues: [], calls: [], down: false };
  const add = input => {
    const n = linear.issues.length + 1;
    const issue = {
      id: `issue-${n}`,
      identifier: `JOV-${9000 + n}`,
      url: `https://linear.app/jovie/issue/JOV-${9000 + n}`,
      stateId: 'state-backlog',
      labelIds: [],
      comments: [],
      createdAt: '2026-12-24T12:00:00Z',
      ...input,
    };
    linear.issues.unshift(issue);
    return issue;
  };
  linear.add = add;
  linear.close = issue => {
    issue.stateId = 'state-done';
  };
  linear.labels = issue => issue.labelIds.map(id => labelNode(id).name);
  const node = issue => ({
    ...issue,
    state: STATES.find(s => s.id === issue.stateId),
    labels: { nodes: issue.labelIds.map(labelNode) },
  });
  const byId = id => linear.issues.find(i => i.id === id);
  const byTitle = part => linear.issues.filter(i => i.title.includes(part));
  const byLabel = name =>
    linear.issues.filter(i => i.labelIds.includes(`label:${name}`));
  const found = rows => ({ issues: { nodes: rows.map(node) } });
  const team = { states: { nodes: STATES }, labels: { nodes: [] } };
  const update = (id, input) => {
    Object.assign(byId(id), input);
    return { issueUpdate: { success: true, issue: byId(id) } };
  };
  const operations = {
    FindOpenIncidents: v => ({
      team,
      ...found(
        byTitle(v.filter.title.contains).filter(
          i => !v.filter.state.type.nin.includes(node(i).state.type)
        )
      ),
    }),
    CloseStaleIncident: v => update(v.id, { stateId: v.done }),
    CreateIncident: v => ({
      issueCreate: { success: true, issue: add(v.input) },
    }),
    CountHeadIncidents: v =>
      found(
        linear.issues.filter(
          i =>
            i.createdAt >= v.filter.createdAt.gte &&
            v.filter.and.every(part => i.title.includes(part.title.contains))
        )
      ),
    AddLinearIssueComment: v => {
      byId(v.id).comments.push(v.body);
      return { commentCreate: { success: true, comment: { id: 'comment' } } };
    },
    FindLinearCommentMarker: v => ({
      issue: {
        comments: {
          nodes: byId(v.id)
            .comments.filter(body => body.includes(v.marker))
            .map(body => ({ id: 'comment', body })),
        },
      },
    }),
    FindIncidentOwner: v => found(byLabel(v.labelName)),
    FindIssueByRemediationLabel: v => found(byLabel(v.labelName)),
    FindIssueByFingerprint: v => ({ team, ...found(byTitle(v.fingerprint)) }),
    FindTeamLabel: v => ({
      team: { labels: { nodes: [labelNode(`label:${v.name}`)] } },
    }),
    CreateRemediationLabel: v => ({
      issueLabelCreate: {
        success: true,
        issueLabel: labelNode(`label:${v.name}`),
      },
    }),
    CreateDedupedLinearIssue: v => ({
      issueCreate: { success: true, issue: add(v) },
    }),
    UpdateDedupedLinearIssue: v => update(v.id, v.input),
  };
  vi.stubEnv('LINEAR_API_KEY', 'linear-key');
  vi.stubEnv(
    'LINEAR_COOLDOWN_STATE_DIR',
    mkdtempSync(join(tmpdir(), 'linear-fake-'))
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) => {
      const { query, variables } = JSON.parse(String(init.body));
      const name = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
      linear.calls.push(name);
      if (linear.down) return new Response('down', { status: 500 });
      if (!operations[name]) throw new Error(`unrouted Linear call: ${name}`);
      return Response.json({ data: operations[name](variables) });
    })
  );
  return linear;
}

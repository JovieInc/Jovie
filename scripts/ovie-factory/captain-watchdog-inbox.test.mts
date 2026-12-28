import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LinearClient } from '../../packages/api-client/linear.ts';
import { decide, emptyState } from './captain-watchdog.mts';
import {
  act,
  type CapyThread,
  capyClient,
  loadInbox,
  toCaptain,
} from './captain-watchdog-run.mts';

const now = '2026-12-27T00:00:00Z';
const visible = {
  status: 'waiting',
  archived: false,
  projectId: 'project',
  authorId: 'owner',
  visibility: 'org',
  lastModelId: null,
  updatedAt: now,
  queuedAt: null,
  needsYou: true,
  ask: { key: 'private-question', kind: 'conversation' },
} satisfies CapyThread;
const entry = { thread: 'JOVI-1', name: 'One', charter: 'JOV-1' };

test('captains come from every page, within the charter owner and project only', async () => {
  const first = { ...visible, name: 'One', id: 'jam_a' };
  const second = { ...visible, name: 'Two', id: 'jam_b' };
  const api = capyClient('test', async url => {
    const path = new URL(String(url));
    if (path.pathname.endsWith('/threads/JOVI-1')) return Response.json(first);
    assert.equal(path.pathname, '/api/v1/captains');
    if (path.searchParams.get('cursor') === '2:b')
      return Response.json({ items: [second], cursor: null });
    return Response.json({
      items: [
        first,
        { ...second, id: 'foreign', projectId: 'other' },
        { ...second, id: 'private', visibility: 'private' },
        { ...second, id: 'different', authorId: 'elsewhere' },
        { ...second, id: 'archived', archived: true },
      ],
      cursor: '2:b',
    });
  });
  assert.deepEqual(
    (await api.roster([entry])).map(r => [r.thread, r.charter]),
    [
      ['JOVI-1', 'JOV-1'],
      ['jam_b', null],
    ]
  );
  await assert.rejects(
    capyClient('test', async () => Response.json(first)).roster([]),
    /no Capy access/
  );
});

test('a fresh replay reconciles questions against Linear without credentials, automatic answers or duplicate writes', async () => {
  const rows: {
    id: string;
    description: string;
    state: { type: string };
    labels: { nodes: { id: string }[] };
  }[] = [];
  const calls: string[] = [];
  const client = {
    async graphql(
      query: string,
      vars: {
        input: { id: string; description: string; labelIds: string[] };
        id: string;
        labelId: string;
      }
    ) {
      if (query.includes('WatchdogInbox'))
        return {
          teams: {
            nodes: [{ id: 'team', labels: { nodes: [{ id: 'label' }] } }],
          },
          issues: { nodes: rows, pageInfo: { hasNextPage: false } },
        };
      if (query.includes('OpenWatchdogAsk')) {
        assert.deepEqual(vars.input.labelIds, ['label']);
        assert.doesNotMatch(JSON.stringify(vars), /private-question/);
        calls.push('open');
        rows.push({
          ...vars.input,
          state: { type: 'started' },
          labels: { nodes: [{ id: 'label' }] },
        });
        return { issueCreate: { success: true } };
      }
      assert.match(query, /issueRemoveLabel/);
      assert.equal(vars.labelId, 'label');
      const row = rows.find(row => row.id === vars.id);
      assert.ok(row);
      row.labels.nodes = [];
      calls.push('close');
      return { issueRemoveLabel: { success: true } };
    },
  } as unknown as LinearClient;
  async function replay(record: CapyThread) {
    const captain = toCaptain(entry, record, null, {
      open: 0,
      next: null,
      movedAt: null,
    });
    const snapshot = { now, captains: [captain] };
    const inbox = await loadInbox(client, snapshot);
    const { decisions } = decide(snapshot, emptyState());
    await act(
      decisions,
      { now, models: {}, breakerTripped: false, rollup: null },
      {
        inbox,
        status: async () => assert.fail(),
        send: async () => assert.fail(),
        incident: async () => assert.fail(),
        comment: async () => assert.fail(),
      }
    );
  }
  await replay(visible);
  await replay(visible);
  assert.deepEqual(calls, ['open']);
  await replay({
    ...visible,
    ask: { ...visible.ask, key: 'private-question-b' },
  });
  assert.deepEqual(calls, ['open', 'open']);
  const idle = {
    ...visible,
    status: 'idle',
    ask: undefined,
    needsYou: undefined,
  } as const;
  await replay(idle);
  assert.deepEqual(calls, ['open', 'open']);
  await replay({ ...idle, needsYou: false });
  await replay({ ...idle, needsYou: false });
  assert.deepEqual(calls, ['open', 'open', 'close', 'close']);
});

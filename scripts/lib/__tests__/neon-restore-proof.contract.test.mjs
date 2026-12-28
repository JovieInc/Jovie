import { describe, expect, it } from 'vitest';
import { HISTORY_SECONDS, keepHistory } from '../../ci/neon-history-window.mjs';
import {
  compare,
  contentSql,
  EXACT_BYTES,
  isOurCopy,
  proveRestore,
  verdict,
} from '../../ci/neon-restore-proof.mjs';

const START = Date.parse('2026-01-02T12:00:00Z');
const main = { id: 'br-live', name: 'main', default: true, protected: true };
const shape = [
  ['schema', 'abc'],
  ['table', 'public', 'users', '8192', '16384', 't', 't'],
];
const live = [
  ['any', 'public.users', 't'],
  ['rows', 'public.users', '2', '77'],
  ['newest', 'public.users', String(START / 1000 - 3700)],
];

function harness({ record = {}, copy = live, window = 86400 } = {}) {
  const calls = [];
  const queries = [];
  const log = [];
  let made = null;
  /** @param {string} path @param {{ method?: string, body?: any }} [options] */
  const neon = async (path, { method = 'GET', body } = {}) => {
    calls.push({ method, path, body });
    if (path === '') return { project: { history_retention_seconds: window } };
    if (path === '/branches' && method === 'POST') {
      made = {
        id: 'br-copy',
        default: false,
        protected: false,
        created_at: new Date(START).toISOString(),
        ...body.branch,
        ...record,
      };
      return { branch: { id: 'br-copy' } };
    }
    if (path === '/branches') return { branches: made ? [main, made] : [main] };
    if (path.startsWith('/connection_uri')) {
      const id = new URLSearchParams(path.split('?')[1]).get('branch_id');
      return { uri: `postgresql://owner:pw@${id}.example.com/neondb` };
    }
    if (method === 'DELETE') made = null;
    return made ? { branch: made } : null;
  };
  const query = async (uri, sql) => {
    queries.push({ uri, sql });
    if (sql[0] === 'SELECT 1') return [['1']];
    if (sql.length === 2 && sql[1].includes("'table'")) return shape;
    return uri.includes('br-live') ? live : copy;
  };
  const go = () =>
    proveRestore({
      neon,
      query,
      runId: '12345678',
      now: () => START,
      wait: async () => {},
      log: line => log.push(line),
      mask: () => {},
    });
  const deletes = () => calls.filter(call => call.method === 'DELETE');
  return { calls, queries, log, go, deletes };
}

describe('neon restore proof', () => {
  it('copies production from the past, compares, then deletes only the copy', async () => {
    const h = harness();
    const { problems } = await h.go();
    expect(problems).toEqual([]);
    const { body } = h.calls.find(call => call.method === 'POST');
    expect(body.branch).toEqual({
      name: 'restore-proof-12345678-1',
      parent_id: 'br-live',
      parent_timestamp: '2026-01-02T11:00:00.000Z',
      expires_at: '2026-01-02T14:00:00.000Z',
    });
    expect(h.deletes().map(call => call.path)).toEqual(['/branches/br-copy']);
    expect(h.log.at(-1)).toBe(
      'Copy deleted: true. Production branch still there: true.'
    );
    expect(h.log.join('\n')).not.toMatch(/pw|example\.com|77/);
  });

  it('only ever reads', async () => {
    const h = harness();
    await h.go();
    for (const { sql } of h.queries)
      for (const text of sql) expect(text.trim()).toMatch(/^SELECT/);
  });

  it.each([
    { default: true },
    { protected: true },
    { name: 'main' },
    { parent_id: 'br-other' },
    { created_at: '2026-01-01T00:00:00Z' },
    { default: undefined },
  ])('leaves a branch it cannot confirm as its own: %j', async record => {
    const h = harness({ record });
    await h.go();
    expect(h.deletes()).toEqual([]);
  });

  it('deletes the copy when the comparison breaks', async () => {
    const h = harness({ copy: null });
    await expect(h.go()).rejects.toThrow();
    expect(h.deletes()).toHaveLength(1);
  });

  it('makes no copy when the point is outside the history', async () => {
    const h = harness({ window: 600 });
    await expect(h.go()).rejects.toThrow('outside that history');
    expect(h.calls.some(call => call.method !== 'GET')).toBe(false);
  });

  it('fails when the copy holds other data', async () => {
    const h = harness({
      copy: [
        ['any', 'public.users', 'f'],
        ['rows', 'public.users', '0', '0'],
      ],
    });
    const { problems } = await h.go();
    expect(problems.join()).toContain('fewer than half');
    expect(problems.join()).toContain('holds nothing');
    expect(h.deletes()).toHaveLength(1);
  });
});

it('never treats the parent as the copy', () => {
  const ours = { id: 'a', name: 'main', parentId: 'a', startedAt: START };
  expect(isOurCopy({ ...main, id: 'a', parent_id: 'a' }, ours)).toBe(false);
});

it('does not read big tables in full', () => {
  const big = {
    key: 'public.big',
    from: '"public"."big"',
    heap: EXACT_BYTES + 1,
    total: 0,
    id: true,
    created: true,
  };
  expect(contentSql([big], '2026-01-01T00:00:00Z')).toEqual([]);
});

it('names a table that did not come back', () => {
  const tables = [{ key: 'public.a', heap: 1 }];
  const result = compare({
    live: [],
    copy: [],
    tables,
    copyTables: [],
    restoredTo: '2026-01-01T00:00:00Z',
  });
  expect(verdict(result).join()).toContain('missing tables: public.a');
});

describe('neon history window', () => {
  const project = (seconds, extra = {}) => ({
    id: 'p',
    name: 'db',
    settings: { quota: {} },
    history_retention_seconds: seconds,
    ...extra,
  });
  /** @param {object[]} reads */
  const run = async reads => {
    const patches = [];
    /** @param {string} path @param {{ method?: string, body?: object }} [options] */
    const neon = async (path, { method = 'GET', body } = {}) => {
      if (method === 'PATCH') patches.push({ path, body });
      return method === 'PATCH' ? {} : { project: reads.shift() };
    };
    const error = await keepHistory({ neon, log: () => {} }).catch(e => e);
    return { patches, error };
  };

  it('changes only the history window and reads it back', async () => {
    const { patches, error } = await run([
      project(86400),
      project(HISTORY_SECONDS),
    ]);
    expect(error).toBeUndefined();
    expect(patches).toEqual([
      {
        path: '',
        body: { project: { history_retention_seconds: 604800 } },
      },
    ]);
  });

  it('writes nothing when the window is right already', async () => {
    const { patches, error } = await run([
      project(HISTORY_SECONDS),
      project(HISTORY_SECONDS),
    ]);
    expect(error).toBeUndefined();
    expect(patches).toEqual([]);
  });

  it('fails when Neon kept the old window or moved another setting', async () => {
    const kept = await run([project(86400), project(86400)]);
    expect(kept.error.message).toContain('did not keep');
    const moved = await run([
      project(86400),
      project(HISTORY_SECONDS, { settings: { quota: { x: 1 } } }),
    ]);
    expect(moved.error.message).toContain('Another project setting');
  });
});

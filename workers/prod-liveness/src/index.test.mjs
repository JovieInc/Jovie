import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker, { nextState, probe, run } from './index.ts';

const res = (status, headers = {}) => new Response('', { status, headers });
test('dry outage pages within three minutes and wakes continuity only on transitions', async () => {
  const store = new Map();
  const env = {
    STATE: {
      get: async k => store.get(k),
      put: async (k, v) => store.set(k, v),
    },
    TARGETS: 'https://target.example',
    PAGE_URLS: 'https://page.example',
    CONTINUITY_DISPATCH_TOKEN: 'fixture',
  };
  const pages = [];
  const events = [];
  for (const minute of [1, 2, 3, 32, 33, 34]) {
    const result = await run(env, minute * 60_000, async (url, init) => {
      if (url === env.TARGETS) return res(minute < 33 ? 503 : 200);
      if (url === env.PAGE_URLS) {
        pages.push([minute, JSON.parse(init.body).page]);
        return res(200);
      }
      events.push([minute, String(url), JSON.parse(init.body).event_type]);
      return new Response(null, { status: 204 });
    });
    assert.equal(result.delivered, result.page ? 1 : 0);
  }
  assert.deepEqual(pages, [
    [2, 'down'],
    [32, 'still-down'],
    [33, 'recovered'],
  ]);
  assert.deepEqual(
    events,
    [2, 33].map(minute => [
      minute,
      'https://api.github.com/repos/JovieInc/Jovie/dispatches',
      'production_liveness_page',
    ])
  );
});
test('probe classifies a paused deployment, quota, http failure and network error', async () => {
  assert.equal(
    (
      await probe('https://x', async () =>
        res(503, { 'x-vercel-error': 'DEPLOYMENT_PAUSED' })
      )
    ).cause,
    'paused'
  );
  assert.equal((await probe('https://x', async () => res(402))).cause, 'quota');
  assert.equal((await probe('https://x', async () => res(500))).cause, 'http');
  assert.equal(
    (
      await probe('https://x', async () => {
        throw new Error('x');
      })
    ).cause,
    'network'
  );
  assert.equal((await probe('https://x', async () => res(200))).ok, true);
});
test('pages after two failing minutes, re-pages after 30 minutes, then recovers once', () => {
  const bad = [{ ok: false }],
    good = [{ ok: true }];
  let s = { failures: 0, pagedAt: null };
  let r = nextState(s, bad, 0, 2);
  assert.equal(r.page, null);
  s = r.state;
  r = nextState(s, bad, 60_000, 2);
  assert.equal(r.page, 'down');
  s = r.state;
  r = nextState(s, bad, 120_000, 2);
  assert.equal(r.page, null);
  s = r.state;
  r = nextState(s, bad, 60_000 + 30 * 60_000, 2);
  assert.equal(r.page, 'still-down');
  s = r.state;
  r = nextState(s, good, 40 * 60_000, 2);
  assert.equal(r.page, 'recovered');
  assert.equal(nextState(r.state, good, 41 * 60_000, 2).page, null);
});
test('run pages every configured channel at once and reports undelivered pages', async () => {
  const store = new Map();
  const STATE = {
    get: async k => store.get(k) ?? null,
    put: async (k, v) => {
      store.set(k, v);
    },
  };
  const posts = [];
  const f = async (u, init) => {
    if (init?.method === 'POST') {
      posts.push(u);
      return res(200);
    }
    return res(503, { 'x-vercel-error': 'DEPLOYMENT_PAUSED' });
  };
  const env = {
    STATE,
    TARGETS: 'https://jov.ie/',
    FAILURES_TO_PAGE: '1',
    PAGE_URLS: 'https://a.example/h,https://b.example/h',
  };
  const out = await run(env, 1000, f);
  assert.equal(out.page, 'down');
  assert.deepEqual(posts, ['https://a.example/h', 'https://b.example/h']);
  assert.equal(out.delivered, 2);
  const none = await run(
    {
      STATE: { get: async () => null, put: async () => {} },
      TARGETS: 'https://jov.ie/',
      FAILURES_TO_PAGE: '1',
    },
    1000,
    f
  );
  assert.equal(none.channels, 0);
});

test('emails once per incident (down and recovery, not re-pages) and pages Summer with a signature', async () => {
  const store = new Map();
  const STATE = {
    get: async k => store.get(k) ?? null,
    put: async (k, v) => {
      store.set(k, v);
    },
  };
  const calls = [];
  let up = false;
  const f = async (u, init) => {
    if (init?.method === 'POST') {
      calls.push([u, init]);
      return new Response('{}', { status: 200 });
    }
    return up
      ? new Response('', { status: 200 })
      : new Response('', {
          status: 503,
          headers: { 'x-vercel-error': 'DEPLOYMENT_PAUSED' },
        });
  };
  const env = {
    STATE,
    TARGETS: 'https://jov.ie/',
    FAILURES_TO_PAGE: '1',
    SUMMER_PAGE_URL: 'https://summer.example/summer/v1/events/liveness',
    SUMMER_LIVENESS_SECRET: 's',
    RESEND_API_KEY: 'k',
    EMAIL_TO: 'tim@jov.ie',
  };
  await run(env, 1_000, f);
  const emails = () => calls.filter(c => c[0].includes('resend.com'));
  assert.equal(emails().length, 1);
  const summer = calls.find(c => c[0].includes('summer.example'));
  assert.match(summer[1].headers['x-liveness-signature'], /^[0-9a-f]{64}$/);
  assert.equal(JSON.parse(summer[1].body).incident, '1000');
  await run(env, 40 * 60_000, f); // re-page: Summer again, no new email
  assert.equal(emails().length, 1);
  up = true;
  await run(env, 41 * 60_000, f);
  assert.equal(emails().length, 2);
  assert.equal(
    JSON.parse(
      calls.filter(c => c[0].includes('summer.example')).at(-1)[1].body
    ).incident,
    '1000'
  );
});

test('a failed page writes the state key once and does not arm the quiet window', async () => {
  const puts = [];
  const store = new Map();
  const STATE = {
    get: async k => store.get(k) ?? null,
    put: async (k, v) => {
      puts.push(k);
      store.set(k, v);
    },
  };
  const failing = async (_url, init) =>
    init?.method === 'POST' ? res(500) : res(503);
  const first = await run(
    {
      STATE,
      TARGETS: 'https://jov.ie/',
      FAILURES_TO_PAGE: '1',
      PAGE_URLS: 'https://a.example/h',
    },
    1000,
    failing
  );
  assert.equal(first.delivered, 0);
  assert.equal(puts.filter(key => key === 'state').length, 1);
  assert.equal(JSON.parse(store.get('state')).pagedAt, null);
});

test('a page that reaches no channel does not start the re-page quiet window', async () => {
  const store = new Map();
  const STATE = {
    get: async k => store.get(k) ?? null,
    put: async (k, v) => {
      store.set(k, v);
    },
  };
  const failing = async (u, init) =>
    init?.method === 'POST' ? res(500) : res(503);
  const env = {
    STATE,
    TARGETS: 'https://jov.ie/',
    FAILURES_TO_PAGE: '1',
    PAGE_URLS: 'https://a.example/h',
  };
  const first = await run(env, 1000, failing);
  assert.equal(first.page, 'down');
  assert.equal(first.delivered, 0);
  const second = await run(env, 61_000, failing);
  assert.equal(second.page, 'down', 'the next minute tries to page again');
  const ok = async (u, init) => (init?.method === 'POST' ? res(200) : res(503));
  const third = await run(env, 121_000, ok);
  assert.equal(third.page, 'down');
  assert.equal(third.delivered, 1);
  const fourth = await run(env, 181_000, ok);
  assert.equal(fourth.page, null, 'a delivered page starts the quiet window');
});

test('cron-hub dispatch: unauthenticated or secretless calls are rejected, authenticated runs the probe', async () => {
  const env = { TARGETS: '' };
  const post = headers =>
    new Request('https://x/__cron', { method: 'POST', headers });
  assert.equal((await worker.fetch(post({}), env)).status, 401);
  assert.equal(
    (await worker.fetch(post({ authorization: 'Bearer s' }), env)).status,
    401,
    'no secret configured'
  );
  const ok = await worker.fetch(post({ authorization: 'Bearer s' }), {
    ...env,
    CRON_HUB_SECRET: 's',
  });
  assert.equal(ok.status, 200);
});

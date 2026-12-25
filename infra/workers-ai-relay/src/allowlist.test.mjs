import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, env, get, MODEL } from './fixtures.mjs';
import { ALLOWED_MODELS, EMBEDDING_MODELS } from './index.ts';

test('refuses models outside the allowlist', async () => {
  const res = await call(env(), {
    body: {
      model: '@cf/meta/llama-3.1-8b-instruct',
      messages: [{ role: 'user', content: 'x' }],
    },
  });
  assert.equal(res.status, 400);
});

test('admits helpfulness subject and cheap judge (answerer ≠ judge)', async () => {
  const seen = [];
  const e = env({
    AI: {
      run: async model => {
        seen.push(model);
        return { id: 'ok', choices: [] };
      },
    },
  });
  for (const model of ['@cf/zai-org/glm-5.3', '@cf/openai/gpt-oss-120b']) {
    const res = await call(e, {
      body: { model, messages: [{ role: 'user', content: 'x' }] },
    });
    assert.equal(res.status, 200, model);
  }
  assert.deepEqual(seen, ['@cf/zai-org/glm-5.3', '@cf/openai/gpt-oss-120b']);
});

test('refuses the retired strong judge', async () => {
  const res = await call(env(), {
    body: {
      model: '@cf/deepseek-ai/deepseek-v4-pro-0813',
      messages: [{ role: 'user', content: 'x' }],
    },
  });
  assert.equal(res.status, 400);
});

test('withdraws 1017 at the alias boundary before inference', async t => {
  assert.equal(MODEL, '@cf/deepseek-ai/deepseek-v4.1-flash-1017');
  const cutoff = Date.parse('2026-12-28T00:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now: cutoff - 1 });
  const run = t.mock.fn(async () => ({ choices: [] }));
  const e = env({ AI: { run } });
  assert.equal((await call(e)).status, 200);
  t.mock.timers.tick(1);
  const denied = await call(e);
  assert.equal(denied.status, 410);
  assert.match(await denied.text(), /1214/);
  const models = await (await get(e, '/v1/models')).json();
  assert.deepEqual(
    models.data.map(m => m.id),
    [...ALLOWED_MODELS, ...EMBEDDING_MODELS.keys()].filter(id => id !== MODEL)
  );
  assert.equal(
    (
      await call(e, {
        body: {
          model: '@cf/zai-org/glm-5.3',
          messages: [{ role: 'user', content: 'hi' }],
        },
      })
    ).status,
    200
  );
  assert.deepEqual(
    run.mock.calls.map(c => c.arguments[0]),
    [MODEL, '@cf/zai-org/glm-5.3']
  );
});

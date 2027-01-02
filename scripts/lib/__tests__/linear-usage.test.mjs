import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { credentialHash, LINEAR_API_URL } from '../linear-cooldown.mjs';
import {
  linearOperationFamily,
  linearUsageStateRoot,
  recordLinearUsage,
} from '../linear-usage.mjs';

test('linearOperationFamily classifies GraphQL like lane_runner', () => {
  assert.equal(linearOperationFamily('mutation X {}'), 'mutation');
  assert.equal(
    linearOperationFamily(
      'query { issues(filter:{state:{name:{eq:"Todo"}}}) {} }'
    ),
    'todo-inventory'
  );
  assert.equal(
    linearOperationFamily('query { issue(id: "x") {} }'),
    'exact-issue'
  );
});

test('recordLinearUsage persists hourly attempt accounting', async () => {
  const root = mkdtempSync(join(tmpdir(), 'linear-usage-'));
  const env = { LANES_STATE: root };
  const key = 'test-linear-key';
  const query = 'mutation { issueUpdate {} }';
  await recordLinearUsage(
    {
      key,
      query,
      caller: 'golden-path-intake',
      outcome: 'success',
      headers: new Headers({
        'x-complexity': '3',
        'x-ratelimit-requests-remaining': '1499',
      }),
      attempted: true,
    },
    env
  );
  await recordLinearUsage(
    {
      key,
      query,
      caller: 'golden-path-intake',
      outcome: 'rate-limited',
      attempted: true,
    },
    env
  );
  await recordLinearUsage(
    { key, query, caller: 'golden-path-intake', attempted: false },
    env
  );
  const path = join(linearUsageStateRoot(env), 'linear-usage.json');
  const data = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(data.schema, 'jovie-linear-usage/v1');
  const hour = String(Math.floor(Date.now() / 1000 / 3600));
  const scopeRow = data.windows[hour]?.[credentialHash(key, LINEAR_API_URL)];
  assert.ok(scopeRow);
  const row = scopeRow['golden-path-intake']?.mutation;
  assert.ok(row);
  assert.equal(row.httpAttempts, 2);
  assert.equal(row.cooldownSkips, 1);
  assert.equal(row.successes, 1);
  assert.equal(row.errors, 1);
  assert.equal(row.rateLimited, 1);
  assert.equal(row.complexityConsumed, 3);
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { logOnlyHandlers, scan } from './server-log-catches.mjs';

test('server catch clauses and rejected promises are counted separately', () => {
  const code = `
try {} catch (err) { logger.warn("failed"); console.error(err); }
try {} catch { writeServerLog("warn","failed"); }
try {} catch (err) { logger.error(err); void captureError("failed",err); }
work().catch(err=>logger.warn(err));
work().catch(err=>{console.error(err);captureWarning("reason",err)});
try {} catch {logger.error("failed"); later(()=>captureError("unrelated"));}
// catch (err) {logger.warn("comment")}
`;
  assert.deepEqual(
    logOnlyHandlers('server.ts', code).map(row => row.kind),
    ['catch', 'catch', 'promise', 'catch']
  );
  assert.deepEqual(logOnlyHandlers('client.ts', "'use client';" + code), []);
});

test('server log-only handlers cannot increase', () => {
  const path = 'scripts/invariants/server-log-catches.json';
  const baseline = JSON.parse(readFileSync(path, 'utf8'));
  const rows = scan();
  const current = {
    catch: rows.filter(r => r.kind === 'catch').length,
    promise: rows.filter(r => r.kind === 'promise').length,
  };
  if (process.env.LIST_SERVER_CATCHES)
    for (const r of rows) console.log(r.kind, r.file + ':' + r.line);
  // A reduction must update the checked-in counts so it cannot be spent later.
  assert.deepEqual(
    current,
    baseline,
    'Review log-only handlers with LIST_SERVER_CATCHES=1. Lower the baseline when clearing handlers.'
  );
  const base = process.env.GITHUB_BASE_REF || 'main';
  let previous;
  try {
    previous = execFileSync('git', ['show', `origin/${base}:${path}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    // First rollout or shallow checkout without the target ref.
    previous = '{"catch":241,"promise":27}';
  }
  const ceiling = JSON.parse(previous);
  for (const kind of ['catch', 'promise'])
    assert.ok(
      current[kind] <= ceiling[kind],
      `${kind} count exceeds ${ceiling[kind]}`
    );
});

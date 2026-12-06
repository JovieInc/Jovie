import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { planAdvisories } from './lib/security-advisory-policy.mjs';
import { upsertExceptionRenewal } from './lib/security-advisory-renewal.mjs';

const NOW = new Date('2026-10-25T12:00:00Z');
const hoursAgo = h => new Date(NOW.getTime() - h * 3_600_000).toISOString();

function alert(
  n,
  {
    severity = 'high',
    ghsa = 'GHSA-aaaa-bbbb-cccc',
    pkg = 'left-pad',
    state = 'open',
    ageH = 1,
    fixedAgoH = null,
    scope = 'runtime',
  } = {}
) {
  return {
    number: n,
    state,
    created_at: hoursAgo(ageH),
    fixed_at: fixedAgoH == null ? null : hoursAgo(fixedAgoH),
    html_url: `https://github.com/x/y/security/dependabot/${n}`,
    dependency: {
      package: { name: pkg, ecosystem: 'npm' },
      scope,
      manifest_path: 'pnpm-lock.yaml',
    },
    security_advisory: { ghsa_id: ghsa, severity, summary: 'bad thing' },
    security_vulnerability: { first_patched_version: { identifier: '2.0.0' } },
  };
}

test('exception renewal is due within seven days only while an alert is open', () => {
  const exception = {
    ghsa: 'ghsa-aaaa-bbbb-cccc',
    package: 'left-pad',
    owner: 'security@example.test',
    reason: 'Unreachable in production.',
    expires: '2026-11-01T12:00:00.000Z',
  };
  const alerts = [alert(1, { ageH: 400 }), alert(2, { ageH: 400 })];
  const planAt = (
    now,
    selectedAlerts = alerts,
    selectedException = exception
  ) =>
    planAdvisories({
      alerts: selectedAlerts,
      exceptions: [selectedException],
      now: new Date(now),
    });

  assert.equal(planAt('2026-10-25T11:59:59.999Z').renewals.length, 0);
  const boundary = planAt(NOW);
  assert.equal(boundary.renewals.length, 1);
  assert.equal(boundary.breaches.length + boundary.expiredExceptions.length, 0);
  const sixDays = planAt('2026-10-26T12:00:00Z');
  assert.deepEqual(sixDays.renewals, boundary.renewals);
  assert.equal(sixDays.upserts[0].dueAt, boundary.upserts[0].dueAt);
  assert.equal(planAt(NOW, [alert(1, { state: 'fixed' })]).renewals.length, 0);
  assert.equal(planAt(NOW, [alert(1, { pkg: 'other' })]).renewals.length, 0);
  const other = planAt(NOW, [alert(1, { pkg: 'other' })], {
    ...exception,
    package: 'other',
  });
  assert.notEqual(
    other.renewals[0].fingerprint,
    boundary.renewals[0].fingerprint
  );
  const punctuation = planAdvisories({
    alerts: [...alerts, alert(3, { pkg: 'left.pad' })],
    exceptions: [exception, { ...exception, package: 'left.pad' }],
    now: NOW,
  });
  assert.equal(new Set(punctuation.renewals.map(r => r.fingerprint)).size, 2);
  const expired = planAt(exception.expires);
  assert.equal(expired.renewals.length, 0);
  assert.equal(expired.breaches.length, 1);
  assert.equal(expired.expiredExceptions.length, 1);
});

test('renewal creates and updates the same assigned issue without renewing the policy file', async () => {
  const policyFile = new URL(
    './security/advisory-exceptions.json',
    import.meta.url
  );
  const before = readFileSync(policyFile, 'utf8');
  const exception = Object.freeze({
    ghsa: 'GHSA-aaaa-bbbb-cccc',
    package: 'left-pad',
    owner: 'security@example.test',
    reason: 'Unreachable in production.',
    expires: '2026-11-01T12:00:00.000Z',
  });
  const [renewal] = planAdvisories({
    alerts: [alert(1)],
    exceptions: [exception],
    now: NOW,
  }).renewals;
  let issue;
  let updates = 0;
  const fetchImpl = async (_url, { body }) => {
    const { query, variables } = JSON.parse(body);
    let data;
    if (query.includes('query RenewalOwner')) {
      assert.equal(variables.owner, exception.owner);
      data = { users: { nodes: [{ id: 'owner-id', active: true }] } };
    } else if (query.includes('query FindIssueByFingerprint')) {
      assert.equal(variables.fingerprint, renewal.fingerprint);
      data = {
        team: {
          states: { nodes: [{ id: 'todo', name: 'Todo', type: 'unstarted' }] },
        },
        issues: { nodes: issue ? [issue] : [] },
      };
    } else if (query.includes('mutation CreateDedupedLinearIssue')) {
      assert.equal(issue, undefined);
      assert.equal(variables.assigneeId, 'owner-id');
      assert.ok(variables.description.includes(exception.reason));
      assert.ok(variables.description.includes(exception.expires));
      assert.match(
        variables.description,
        /30 days out.*remove it once the alert is fixed/
      );
      issue = { id: 'one-issue', identifier: 'JOV-1', title: variables.title };
      data = { issueCreate: { success: true, issue } };
    } else {
      assert.match(query, /mutation UpdateDedupedLinearIssue/);
      assert.equal(variables.id, issue.id);
      assert.equal(variables.input.assigneeId, 'owner-id');
      assert.match(variables.input.description, /Updated reachability proof/);
      updates += 1;
      data = { issueUpdate: { success: true, issue } };
    }
    return Response.json({ data });
  };
  const options = { apiKey: 'fixture-renewal-key', fetchImpl };
  const created = await upsertExceptionRenewal(renewal, options);
  assert.equal(created.action, 'created');
  const refreshed = await upsertExceptionRenewal(
    {
      ...renewal,
      exception: { ...exception, reason: 'Updated reachability proof' },
    },
    options
  );
  assert.equal(refreshed.action, 'updated');
  assert.equal(refreshed.id, created.id);
  assert.equal(updates, 1);
  assert.equal(readFileSync(policyFile, 'utf8'), before);
});

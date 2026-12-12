import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  assessDatabaseCertificationEvidence,
  assessInertJUnit,
  parseFailedJUnitCases,
} from './database-certification-evidence.mjs';

const samplePass = `<?xml version="1.0"?>
<testsuites>
  <testsuite>
    <testcase classname="rls" name="RLS access control" time="0.1"/>
    <testcase classname="links" name="add link outcome" time="0.2"/>
  </testsuite>
</testsuites>`;

const sampleFailed = `<?xml version="1.0"?>
<testsuites>
  <testsuite>
    <testcase classname="rls" name="RLS access control" time="0.1"/>
    <testcase classname="integration" name="profile switch" time="0.2">
      <failure message="duplicate key idx_creator_profiles_one_claimed_per_user" type="Error"/>
    </testcase>
  </testsuite>
</testsuites>`;

test('assessInertJUnit rejects empty or skipped suites', () => {
  assert.equal(assessInertJUnit('<testsuites/>').ok, false);
  assert.equal(assessInertJUnit(samplePass).ok, true);
  const skipped = samplePass.replace(
    '<testcase classname="links"',
    '<testcase classname="links"><skipped/></testcase><testcase classname="x"'
  );
  assert.equal(assessInertJUnit(skipped).ok, false);
});

test('parseFailedJUnitCases extracts classname, name, and message', () => {
  const failures = parseFailedJUnitCases(sampleFailed);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].classname, 'integration');
  assert.match(failures[0].message, /duplicate key/);
});

test('successful migration and integration pass with live junit', () => {
  const result = assessDatabaseCertificationEvidence({
    junitXml: samplePass,
    integrationOutcome: 'success',
    migrationOutcome: 'success',
  });
  assert.equal(result.ok, true);
});

test('failed integration emits per-test ::error lines', () => {
  const result = assessDatabaseCertificationEvidence({
    junitXml: sampleFailed,
    integrationOutcome: 'failure',
    migrationOutcome: 'success',
  });
  assert.equal(result.ok, false);
  assert.ok(
    result.errors?.some(line =>
      line.includes('Integration test failed: integration > profile switch')
    )
  );
});

test('failed migration surfaces prior-release compatibility error', () => {
  const result = assessDatabaseCertificationEvidence({
    junitXml: samplePass,
    integrationOutcome: 'success',
    migrationOutcome: 'failure',
  });
  assert.equal(result.ok, false);
  assert.ok(
    result.errors?.some(line => line.includes('migration compatibility'))
  );
});

test('workflow references the evidence script', () => {
  const ci = readFileSync(
    new URL('../../.github/workflows/ci.yml', import.meta.url),
    'utf8'
  );
  assert.match(ci, /scripts\/ci\/database-certification-evidence\.mjs/);
  assert.match(ci, /steps\.integration-tests\.outcome/);
  assert.match(ci, /steps\.migration-upgrade\.outcome/);
});

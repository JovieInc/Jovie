import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  CASE_SCHEMA,
  reconcileSkillEvalInventory,
  WAIVERS_SCHEMA,
} from './inventory.mjs';

const PINNED_NOW = '2026-12-08T12:00:00.000Z';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'skill-eval-inventory-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

function minimalCatalog() {
  return [
    { name: 'alpha', paths: ['.claude/skills/alpha/SKILL.md'] },
    { name: 'beta', paths: ['.claude/skills/beta/SKILL.md'] },
  ];
}

function caseFile(skill, should, shouldNot) {
  return JSON.stringify({
    schema: CASE_SCHEMA,
    skill,
    routing: {
      should: should.map(prompt => ({ prompt, source: 'golden' })),
      shouldNot: shouldNot.map(prompt => ({ prompt, source: 'golden' })),
    },
    tasks: [],
  });
}

function waiver(extra = {}) {
  return {
    category: 'non-routable-procedure',
    reason: 'Documented procedural skill with no routable description surface.',
    reviewedBy: 'test',
    reviewedAt: '2026-12-01',
    reviewBy: '2027-03-01',
    ref: 'JOV-16999',
    ...extra,
  };
}

test('real repo inventory reconciles 58/58 with no omissions', () => {
  const report = reconcileSkillEvalInventory({
    now: PINNED_NOW,
    failOnStale: true,
  });
  assert.equal(report.ok, true, report.errors.join('; '));
  assert.equal(report.scoreboardStatus, 'green');
  assert.equal(report.summary.catalogCount, 58);
  assert.equal(report.summary.evaluatedCount + report.summary.waivedCount, 58);
  assert.equal(report.summary.omittedCount, 0);
});

test('deliberate red: omitted catalog skill fails closed', () => {
  const report = reconcileSkillEvalInventory({
    skills: minimalCatalog(),
    cases: [
      {
        skill: 'alpha',
        file: 'cases/alpha.json',
        routing: {
          should: [{ prompt: 'alpha task', source: 'golden' }],
          shouldNot: [{ prompt: 'beta task', source: 'golden' }],
        },
      },
    ],
    waivers: { schema: WAIVERS_SCHEMA, waivers: {} },
    packs: [],
    now: PINNED_NOW,
  });
  assert.equal(report.ok, false);
  assert.equal(report.scoreboardStatus, 'red');
  assert.match(report.errors.join('\n'), /omitted-skill: "beta"/);
});

test('deliberate red: missing waivers file is measurement-missing', () => {
  const root = fixture({
    'scripts/skill-evals/cases/alpha.json': caseFile('alpha', ['go'], ['stop']),
    '.claude/skills/alpha/SKILL.md':
      '---\nname: alpha\ndescription: Use when alpha.\n---\n',
  });
  const report = reconcileSkillEvalInventory({
    root,
    skills: [{ name: 'alpha', paths: ['.claude/skills/alpha/SKILL.md'] }],
    now: PINNED_NOW,
  });
  assert.equal(report.scoreboardStatus, 'missing');
  assert.match(report.errors.join('\n'), /waivers\.json not found/);
  rmSync(root, { recursive: true, force: true });
});

test('deliberate red: empty routing case fails', () => {
  const report = reconcileSkillEvalInventory({
    skills: [{ name: 'alpha', paths: ['.claude/skills/alpha/SKILL.md'] }],
    cases: [{ skill: 'alpha', file: 'cases/alpha.json', routing: {} }],
    waivers: { schema: WAIVERS_SCHEMA, waivers: {} },
    packs: [],
    now: PINNED_NOW,
  });
  assert.equal(report.ok, false);
  assert.match(report.errors.join('\n'), /empty-routing-case/);
});

test('deliberate red: expired waiver is stale and fails when enforced', () => {
  const report = reconcileSkillEvalInventory({
    skills: minimalCatalog(),
    cases: [
      {
        skill: 'alpha',
        file: 'cases/alpha.json',
        routing: {
          should: [{ prompt: 'alpha task', source: 'golden' }],
          shouldNot: [{ prompt: 'beta task', source: 'golden' }],
        },
      },
    ],
    waivers: {
      schema: WAIVERS_SCHEMA,
      waivers: {
        beta: waiver({
          reviewedAt: '2026-01-01',
          reviewBy: '2026-06-01',
        }),
      },
    },
    packs: [],
    now: PINNED_NOW,
    failOnStale: true,
  });
  assert.equal(report.scoreboardStatus, 'stale');
  assert.equal(report.ok, false);
  assert.match(report.errors.join('\n'), /stale-waiver: "beta"/);
  assert.equal(report.staleWaivers.length, 1);
});

test('deliberate red: overlap between case and waiver fails', () => {
  const report = reconcileSkillEvalInventory({
    skills: [{ name: 'alpha', paths: ['.claude/skills/alpha/SKILL.md'] }],
    cases: [
      {
        skill: 'alpha',
        file: 'cases/alpha.json',
        routing: {
          should: [{ prompt: 'go', source: 'golden' }],
          shouldNot: [{ prompt: 'stop', source: 'golden' }],
        },
      },
    ],
    waivers: {
      schema: WAIVERS_SCHEMA,
      waivers: { alpha: waiver() },
    },
    packs: [],
    now: PINNED_NOW,
  });
  assert.match(report.errors.join('\n'), /overlap/);
});

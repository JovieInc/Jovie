import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';
import test from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import { load as parseYaml } from 'js-yaml';
import { readInterfaceRules } from '../pen-review/interface-rules.mjs';
import { BRAND_NAME_COVERAGE_COMMAND } from './brand-name.mjs';
import {
  checkDashboardColor,
  checkDrift,
  checkTitleCaseHeadings,
  DASHBOARD_COLOR_RULES,
  LEGACY_PATH,
  loadRegistry,
  proofErrors,
  REGISTRY_PATH,
  REPO_ROOT,
  TITLE_CASE_HEADING,
  validateRegistry,
} from './lib.mjs';
import { runMatchers, runValidate } from './run.mjs';

test('re-audit watches registered check implementations after landing, never on PRs', () => {
  const workflow =
    /** @type {{on: {push: {branches: string[], paths: string[]}}, permissions: Record<string, string>}} */ (
      parseYaml(
        readFileSync(
          join(REPO_ROOT, '.github/workflows/taste-guardrail-reaudit.yml'),
          'utf8'
        )
      )
    );
  assert.deepEqual(Object.keys(workflow.on), ['push']);
  assert.deepEqual(workflow.on.push.branches, ['main']);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  const watches = path =>
    workflow.on.push.paths.some(pattern => matchesGlob(path, pattern));
  assert.ok(watches('docs/design-system/DESIGN_LEARNING_LEDGER.md'));
  assert.ok(watches('docs/design-system/anti-slop-rules.json'));
  assert.ok(
    watches('docs/design-system/interface-rules.md'),
    'docs/design-system/interface-rules.md does not trigger a re-audit'
  );
  assert.ok(watches('apps/web/styles/design-system.css'));
  assert.ok(watches('scripts/vision/art-evaluator.mjs'));
  for (const rule of loadRegistry().rules) {
    const files = rule.enforcement.check.matchAll(
      /(?:^|\s)((?:apps|packages|scripts)\/[\w./-]+\.(?:[cm]?js|tsx?))\b/gu
    );
    for (const [, file] of files)
      assert.ok(
        watches(file),
        `${rule.id}: ${file} does not trigger a re-audit`
      );
  }
  const webScripts = JSON.parse(
    readFileSync(join(REPO_ROOT, 'apps/web/package.json'), 'utf8')
  ).scripts;
  for (const rule of readInterfaceRules()) {
    const script = /^`?(lint:[\w-]+)/u.exec(rule.owner)?.[1];
    if (!script) continue;
    assert.ok(webScripts[script], `${rule.id}: ${script} is not a script`);
    for (const [, file] of webScripts[script].matchAll(
      /scripts\/([\w./-]+\.(?:[cm]?js|tsx?))\b/gu
    )) {
      const scriptPath = `apps/web/scripts/${file}`;
      assert.ok(
        watches(scriptPath),
        `${rule.id}: ${scriptPath} does not trigger a re-audit`
      );
      for (const [, baseline] of readFileSync(
        join(REPO_ROOT, scriptPath),
        'utf8'
      ).matchAll(/'([\w./-]+\.baseline\.json)'/gu))
        assert.ok(
          watches(`apps/web/${baseline}`),
          `${rule.id}: apps/web/${baseline} does not trigger a re-audit`
        );
    }
  }
  // Guard owners whose inputs already wake this audit must wake it themselves.
  // The census and exception-registry inputs (surfaceCensus.json, the design
  // allowlist and baselines) are watched, but on 2026-12-10 a push changing
  // only those owners (edcaa1cdd5, the census merge-base fix) stayed dark and
  // the audit woke from an unrelated allowlist row in the same push.
  for (const owner of [
    'scripts/design-surface-census.mjs',
    'scripts/design-exception-registry.mjs',
    'scripts/lib/design-exception-metadata.mjs',
    'scripts/lib/surface-recertify.mjs',
  ])
    assert.ok(watches(owner), `${owner} does not trigger a re-audit`);
});

test('re-audit watches the input files an owner script reads', () => {
  const workflow = /** @type {{on: {push: {paths: string[]}}}} */ (
    parseYaml(
      readFileSync(
        join(REPO_ROOT, '.github/workflows/taste-guardrail-reaudit.yml'),
        'utf8'
      )
    )
  );
  const watches = path =>
    workflow.on.push.paths.some(pattern => matchesGlob(path, pattern));
  const webScripts = JSON.parse(
    readFileSync(join(REPO_ROOT, 'apps/web/package.json'), 'utf8')
  ).scripts;
  const inputs = new Set();
  for (const rule of readInterfaceRules()) {
    const script = /^`?(lint:[\w-]+)/u.exec(rule.owner)?.[1];
    if (!script) continue;
    for (const [, file] of webScripts[script].matchAll(
      /scripts\/([\w./-]+\.(?:[cm]?js|tsx?))\b/gu
    ))
      for (const [, input] of readFileSync(
        join(REPO_ROOT, 'apps/web/scripts', file),
        'utf8'
      ).matchAll(/join\(webRoot,\s*'([\w./-]+)'\)/gu))
        inputs.add(`apps/web/${input}`);
  }
  assert.ok(inputs.size > 0, 'no owner-script input was found to check');
  for (const input of inputs)
    assert.ok(
      watches(input),
      `${input} is read by an owner script and does not trigger a re-audit`
    );
});

const put = (root, rel, text) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
const base = () => ({
  schema: 'jovie.anti-slop-rules/v1',
  statusValues: ['enforced', 'shadow', 'in-review', 'planned'],
  kindValues: ['static', 'vision', 'human', 'static+vision', 'human+vision'],
  scopeValues: ['marketing', 'app'],
  mirrors: [],
  judges: [],
  rules: [
    {
      id: 'ASR-001',
      title: 'Example rule',
      statement: 'Example statement text.',
      rationale: 'Because of reasons.',
      source: { by: 'Tim White', date: '2026-10-26', ref: 'test' },
      scope: ['app'],
      severity: 'block',
      enforcement: {
        kind: 'static',
        status: 'enforced',
        check: 'x',
        evidence: ['check.mjs'],
        wiredIn: [{ file: 'lanes.mjs', token: "id: 'x'" }],
      },
    },
  ],
});
const repo = () => {
  const root = mkdtempSync(join(tmpdir(), 'anti-slop-'));
  put(root, 'check.mjs', '//');
  put(root, 'lanes.mjs', "id: 'x'");
  put(root, LEGACY_PATH, JSON.stringify({ files: [] }));
  return root;
};

test('the real registry validates and has no unregistered prose copies', () => {
  const { errors } = runValidate();
  assert.deepEqual(errors, []);
});

test('every rule carries a dated source', () => {
  for (const rule of loadRegistry().rules)
    assert.match(rule.source.date, /^\d{4}-\d{2}-\d{2}$/u);
});

test('deliberate red: an enforced rule whose check is not wired fails', () => {
  const root = repo();
  put(root, 'lanes.mjs', 'nothing here');
  const { errors } = validateRegistry(base(), root);
  assert.ok(errors.some(e => e.includes('not wired')));
});

test('deliberate red: an enforced rule with no planted break, or a false one, fails', () => {
  const [rule] = structuredClone(loadRegistry().rules);
  assert.deepEqual(proofErrors(rule), []);
  const withProof = provenBy =>
    proofErrors({ ...rule, enforcement: { ...rule.enforcement, provenBy } });
  assert.match(withProof([]).join(), /needs provenBy/);
  assert.match(withProof(['DESIGN.md::serif']).join(), /must point at a test/);
  assert.match(
    withProof(['scripts/design-frontend-skill-check.test.mjs::FS-999']).join(),
    /not proven/
  );
  assert.match(withProof(['painted:glitter']).join(), /no planted break/);
});

test('deliberate red: missing evidence, duplicate id and bad scope fail', () => {
  const root = repo();
  const reg = base();
  reg.rules.push({
    ...reg.rules[0],
    scope: ['nope'],
    enforcement: { ...reg.rules[0].enforcement, evidence: ['gone.mjs'] },
  });
  const { errors } = validateRegistry(reg, root);
  assert.ok(errors.some(e => e.includes('duplicate id')));
  assert.ok(errors.some(e => e.includes('evidence missing')));
  assert.ok(errors.some(e => e.includes('scope')));
});

test('deliberate red: a new prose copy of the anti-slop list fails; citing an id passes', () => {
  const root = repo();
  put(
    root,
    '.claude/skills/x/SKILL.md',
    'Reject decorative blobs and icon-in-circle grids.'
  );
  assert.ok(
    checkDrift(base(), root).errors.some(e => e.includes('new prose copy'))
  );
  put(
    root,
    '.claude/skills/x/SKILL.md',
    'Reject decorative blobs. See ASR-001.'
  );
  assert.deepEqual(checkDrift(base(), root).errors, []);
});

test('deliberate red: a mirror that stops citing its id, or cites an unknown id, fails', () => {
  const root = repo();
  const reg = base();
  reg.mirrors = [{ path: 'docs/m.md', ids: ['ASR-001'] }];
  put(root, 'docs/m.md', 'no ids here');
  assert.ok(
    checkDrift(reg, root).errors.some(e => e.includes('does not cite ASR-001'))
  );
  put(root, 'docs/m.md', 'ASR-001 and ASR-999');
  assert.ok(
    checkDrift(reg, root).errors.some(e => e.includes('unknown ASR-999'))
  );
});

test('the legacy ratchet only shrinks: a listed file that stopped copying fails', () => {
  const root = repo();
  put(root, LEGACY_PATH, JSON.stringify({ files: ['docs/old.md'] }));
  put(root, 'docs/old.md', 'clean');
  assert.ok(
    checkDrift(base(), root).errors.some(e => e.includes('only shrinks'))
  );
});

test('registry matchers flag lines in any file type', () => {
  const root = repo();
  put(root, 'a.html', '<p>ok</p>\n<p>bad word</p>');
  const reg = base();
  reg.rules[0].enforcement.matchers = [
    { pattern: 'bad word', files: '\\.html$' },
  ];
  const findings = runMatchers(reg, ['a.html'], root);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 2);
});

test('matchers accept absolute paths (agents pass artifact paths from anywhere)', () => {
  const root = repo();
  put(root, 'abs.html', 'bad word');
  const reg = base();
  reg.rules[0].enforcement.matchers = [{ pattern: 'bad word' }];
  assert.equal(
    runMatchers(reg, [join(root, 'abs.html')], '/some/other/root').length,
    1
  );
});

test('registry path constant points at the committed file', () => {
  assert.equal(REGISTRY_PATH, 'docs/design-system/anti-slop-rules.json');
});

test('generic headings use sentence case, preserving proper names', () => {
  for (const label of [
    'Usage Stats',
    'Loading Profile Settings',
    'Open Links And Music Preview Panel',
  ])
    assert.ok(TITLE_CASE_HEADING.test(`title='${label}'`));
  for (const label of [
    'Usage stats',
    'Loading profile settings',
    'Search Jovie',
    'Open Apple Music',
    'MIDI input',
  ])
    assert.ok(!TITLE_CASE_HEADING.test(`title='${label}'`));
});

test('label ratchet permits legacy only, rejects new and duplicate hits, and requires shrinking', () => {
  const root = repo();
  const file = 'apps/web/components/shell/Player.tsx';
  const line = "<div title='Usage Stats' />";
  put(root, file, line);
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['add', '.'], { cwd: root });
  assert.equal(checkTitleCaseHeadings(root).length, 1);
  put(
    root,
    LEGACY_PATH,
    JSON.stringify({ files: [], titleCaseHeadings: [`${file}: ${line}`] })
  );
  assert.deepEqual(checkTitleCaseHeadings(root), []);
  put(root, file, `${line}\n${line}`);
  assert.equal(checkTitleCaseHeadings(root).length, 1);
  put(root, file, "<div title='Usage stats' />");
  assert.match(checkTitleCaseHeadings(root)[0], /stale baseline/u);
  put(root, LEGACY_PATH, JSON.stringify({ files: [], titleCaseHeadings: [] }));
  assert.deepEqual(checkTitleCaseHeadings(root), []);
});

test('dashboard color rules catch each misuse and pass the sanctioned forms', () => {
  const hit = (id, line) =>
    DASHBOARD_COLOR_RULES.find(rule => rule.id === id).pattern.test(line);
  assert.ok(hit('direction-colored', "  up: 'text-success',"));
  assert.ok(hit('direction-colored', "  down: 'var(--color-error-text)',"));
  assert.ok(!hit('direction-colored', "  positive: 'text-success-text',"));
  assert.ok(hit('direction-selector', ':where(.x[data-direction="up"]) {'));
  assert.ok(
    !hit('direction-selector', ':where(.x[data-sentiment="positive"]) {')
  );
  assert.ok(hit('invalid-color-fn', "stroke='hsl(var(--color-accent))'"));
  assert.ok(hit('accent-on-data', "stroke='var(--color-accent)'"));
  assert.ok(!hit('accent-on-data', "stroke='var(--color-accent-text)'"));
  assert.ok(hit('decorative-color', "iconClassName='text-accent'"));
  assert.ok(hit('decorative-color', "valueClassName='text-success'"));
  assert.ok(!hit('decorative-color', "iconClassName='text-tertiary-token'"));
  assert.ok(!hit('decorative-color', "valueClassName='text-success-text'"));
  assert.ok(hit('raw-status-palette', "className='text-emerald-300'"));
  assert.ok(hit('neon-status-text', '  color: var(--color-accent-green);'));
});

test('dashboard color ratchet permits legacy only and requires shrinking', () => {
  const root = repo();
  const file = 'apps/web/components/organisms/home-loop/Pulse.tsx';
  const line = "  up: 'text-success',";
  put(root, file, line);
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['add', '.'], { cwd: root });
  put(root, LEGACY_PATH, JSON.stringify({ files: [] }));
  assert.match(
    checkDashboardColor(root)[0],
    /ASR-041: keep delta text neutral/u
  );
  const baseline = `direction-colored ${file}: ${line.trim()}`;
  put(
    root,
    LEGACY_PATH,
    JSON.stringify({ files: [], dashboardColor: [baseline] })
  );
  assert.deepEqual(checkDashboardColor(root), []);
  put(root, file, "  positive: 'text-success-text',");
  assert.match(checkDashboardColor(root)[0], /stale baseline/u);
  put(root, 'apps/web/components/marketing/Hero.tsx', line);
  execFileSync('git', ['add', '.'], { cwd: root });
  put(root, LEGACY_PATH, JSON.stringify({ files: [] }));
  assert.deepEqual(checkDashboardColor(root), []);
});

test('settings and shell changes select the existing anti-slop CI lane', async () => {
  const { SOURCE_GUARDS } = await import('../ci-fast-lanes.mjs');
  const guard = SOURCE_GUARDS.find(rule => rule.id === 'anti-slop');
  for (const file of [
    'apps/web/app/app/(shell)/settings/profile/page.tsx',
    'apps/web/components/shell/SidebarInboxLink.tsx',
    'scripts/anti-slop/lib.mjs',
  ])
    assert.ok(guard.inputs.test(file), file);
});

// Source Validation loads guard commands from trusted main. Keep the real
// coverage suite reachable through that existing Node entrypoint on first PR CI.
test('brand spelling assertions pass with per-file V8 coverage floors', () => {
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, FORCE_COLOR: '1' };
  delete env.NO_COLOR; // Exercise ANSI output without conflicting inherited color settings.
  const result = spawnSync(BRAND_NAME_COVERAGE_COMMAND, {
    cwd: REPO_ROOT,
    shell: true,
    encoding: 'utf8',
    env,
    timeout: 120_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  process.stdout.write(result.stdout ?? '');
  process.stderr.write(result.stderr ?? '');
  assert.ifError(result.error);
  assert.equal(
    result.status,
    0,
    'real brand spelling tests and V8 floors must pass'
  );
  const stdout = stripVTControlCharacters(result.stdout);
  assert.match(stdout, /Tests\s+\d+ passed/u);
  assert.match(stdout, /Coverage report from v8/u);
});

test('dashboard metric ratchet rejects the former release accent and a green delta', () => {
  const root = repo();
  const chart =
    'apps/web/components/features/dashboard/ReleaseClicksSparkline.tsx';
  const delta = 'apps/web/components/molecules/ContentMetricDelta.tsx';
  put(root, chart, "<LineChart series={[{ id: 'clicks', emphasis: true }]} />");
  put(root, delta, "<span className='text-success-text'>+12%</span>");
  put(root, LEGACY_PATH, JSON.stringify({ files: [] }));
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['add', '.'], { cwd: root });
  assert.match(checkDashboardColor(root).join('\n'), /pass a metric type/u);
  assert.match(checkDashboardColor(root).join('\n'), /use neutral text/u);
  put(root, chart, "<path stroke='#11afff' />");
  assert.match(checkDashboardColor(root).join('\n'), /paint the data series/u);
  put(root, chart, "<path stroke='var(--metric-clicks)' />");
  put(root, delta, "<span className='text-tertiary-token'>+12%</span>");
  assert.deepEqual(checkDashboardColor(root), []);
});

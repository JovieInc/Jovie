import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deletionCandidates } from './deletion.mjs';
import { fixPrompt } from './fixer.mjs';
import { runPanel } from './judges.mjs';
import { topIssue } from './loop-state.mjs';
import { regressions, scanHelpers } from './restated-helpers.mjs';

function screen(...pairs) {
  return {
    nodes: pairs.map(([nm, tx], i) => ({
      id: `n${i}`,
      p: 'field',
      t: 'text',
      nm,
      tx,
    })),
  };
}

test('deletion precision beats label containment and preserves useful screens', () => {
  const cases = [
    ['Email', 'Helper', 'Enter your email.', true],
    ['New release', 'Badge', 'New release', true],
    ['Share', 'Subtitle', 'Easy as that!', true],
    ['Profile', 'Label', 'Profile', true],
    ['Email', 'Helper', 'Email is private.', false],
    ['Release', 'Badge', 'Release pending', false],
    ['Password', 'Hint', 'At least 12 characters', false],
    ['Upload', 'Subtitle', 'You’re all set!', false],
    ['Save', 'Button', 'Save', false],
  ];
  let baselineHits = 0;
  let baselineTotal = 0;
  let hits = 0;
  let total = 0;
  for (const [title, role, line, expected] of cases) {
    assert.ok(typeof title === 'string' && typeof line === 'string');
    const flagged =
      deletionCandidates(screen(['Title', title], [role, line])).length > 0;
    if (line.toLowerCase().includes(title.toLowerCase())) {
      baselineTotal++;
      if (expected) baselineHits++;
    }
    if (flagged) {
      total++;
      if (expected) hits++;
    }
    assert.equal(flagged, expected, line);
  }
  assert.ok(hits / total > baselineHits / baselineTotal);
});

test('panel lists deletions, but only confirmed targets reach the fixer', async () => {
  const brief = {
    surface: 'Settings',
    mission: 'Edit a profile',
    audience: 'Artists',
  };
  const facts = screen(
    ['Label', 'Name'],
    ['Helper', 'Enter your name.'],
    ['Badge', 'Name']
  );
  for (const confidence of [0, 1]) {
    const panel = await runPanel({
      facts,
      brief,
      auth: { accountId: 'fixture', token: '', source: 'fixture' },
      png: Buffer.alloc(0),
      personas: [],
      vision: async () => '{"material":false,"issue":"","element":"","fix":""}',
      gate: async () => ({
        status: 'evaluated',
        pass: true,
        schema: 'fixture',
        model: 'fixture',
        profile: 'app',
        surface: brief.surface,
        advisory: true,
        certified: false,
      }),
      confirm: async () => confidence,
    });
    assert.equal(panel.complete, true);
    const reader = panel.judges.find(j => j.persona === 'deletion');
    assert.ok(reader && 'findings' in reader);
    assert.equal(reader.findings.length, 2);
    assert.ok(reader.findings.every(f => f.issue.includes('repeats')));
    const issue = topIssue({
      confirmed: panel.judges.filter(j => j.confirmed),
    });
    if (!confidence) assert.equal(issue, null);
    else {
      assert.match(issue.element, /n1/);
      assert.match(
        fixPrompt({ id: 'f', name: 'Form' }, issue, brief),
        /Deletion only.*never rewrite/
      );
    }
  }
});

test('only local static helper pairs block and baseline allowances cannot move or multiply', () => {
  const source = `<Field label="Email" helpText={'Enter your email.'} />`;
  const [hit] = scanHelpers('a.tsx', source);
  const baseline = { [hit.key]: 1 };
  assert.deepEqual(regressions([hit, hit], baseline), [hit]);
  assert.equal(regressions(scanHelpers('b.tsx', source), baseline).length, 1);
  assert.equal(
    scanHelpers(
      'a.tsx',
      '<Field><Label>Name</Label><FieldDescription>Name.</FieldDescription></Field>'
    ).length,
    1
  );
  for (const jsx of [
    '<Field label="Email" helperText="Enter your email to receive a code." />',
    '<Field label="Email" description={value} />',
    '<Field label="Email" hint="Email" {...props} />',
    '<><Field label="Email" /><Field hint="Email" /></>',
  ])
    assert.deepEqual(scanHelpers('a.tsx', jsx), []);
});

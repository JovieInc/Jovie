import assert from 'node:assert/strict';
import { test } from 'node:test';
import { regressions, scanHelpers } from '../restated-helpers.mjs';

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

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, it } from 'vitest';

const cli = join(
  dirname(dirname(dirname(fileURLToPath(import.meta.url)))),
  'component-certificate.mjs'
);
const component = 'packages/ui/atoms/note.tsx';
const atoms = 'packages/ui/atoms';

describe('component certificate companion files', () => {
  let root;
  const write = (name, text) => {
    mkdirSync(join(root, atoms), { recursive: true });
    writeFileSync(join(root, atoms, name), text);
  };
  const criteria = () => {
    const out = join(root, 'report.json');
    const result = spawnSync(
      process.execPath,
      [cli, '--repo-root', root, '--component', component, '--out', out],
      { encoding: 'utf8' }
    );
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const [cert] = JSON.parse(readFileSync(out, 'utf8')).certificates;
    return Object.fromEntries(cert.criteria.map(c => [c.id, c.status]));
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'cert-companions-'));
    write(
      'note.tsx',
      "export function Note({ children }: { children: React.ReactNode }) {\n  return <p className='text-sm text-secondary-token'>{children}</p>;\n}\n"
    );
    write('note.test.tsx', "it('renders', () => { expect(1).toBe(1); });\n");
    write(
      'note.stories.tsx',
      "export default { title: 'UI/Note' };\nexport const Default = {};\n"
    );
    // A sibling whose name only shares a prefix is not a companion.
    write(
      'note-list.states.stories.tsx',
      'export const LongContent = {};\nexport const Rtl = {};\n'
    );
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('counts a11y and state evidence only from the component’s own files', () => {
    const before = criteria();
    assert.equal(before.states, 'fail');
    assert.equal(before.a11y, 'unknown');

    write(
      'note.certificate.test.tsx',
      "import { expectNoA11yViolations } from '../test-utils/a11y';\nit('axe', async () => { await expectNoA11yViolations(document.body); });\n"
    );
    write(
      'note.states.stories.tsx',
      "export default { title: 'UI/Note States' };\nexport const LongContent = {};\nexport const Rtl = {};\n"
    );
    const after = criteria();
    assert.equal(after.states, 'pass');
    assert.equal(after.a11y, 'pass');
    assert.equal(after.tests, 'pass');
  });

  it('gates an app-route component named by its sibling declaration', () => {
    const app = 'apps/web/app/[slug]/_components';
    mkdirSync(join(root, app), { recursive: true });
    const declare = (file, doc) =>
      writeFileSync(
        join(root, file.replace(/\.tsx$/, '.cert.json')),
        JSON.stringify(doc)
      );
    const run = () =>
      spawnSync(process.execPath, [cli, '--repo-root', root, '--gate'], {
        encoding: 'utf8',
      });
    const source = `${app}/Banner.tsx`;
    writeFileSync(
      join(root, source),
      "export function Banner() {\n  return <p className='text-sm'>Hi</p>;\n}\n"
    );
    declare(source, { gates: ['tests', 'a11y'] });
    const red = run();
    assert.equal(red.status, 1, red.stdout);
    assert.match(red.stdout, /Banner\.tsx \[tests\] fail/);

    writeFileSync(
      join(root, `${app}/Banner.test.tsx`),
      "import { expectNoA11yViolations } from 'x';\nit('axe', async () => { expect(1).toBe(1); await expectNoA11yViolations(document.body); });\n"
    );
    const green = run();
    assert.equal(green.status, 0, green.stdout);
    assert.match(green.stdout, /1 gated component\(s\) pass/);

    // A gate for a component that does not exist fails.
    declare(`${app}/Missing.tsx`, { gates: ['tests'] });
    const missing = run();
    assert.equal(missing.status, 1);
    assert.match(missing.stdout, /Missing\.tsx: matches no component/);
    rmSync(join(root, `${app}/Missing.cert.json`));

    // So does a waiver for one, and a malformed or unknown declaration.
    declare(`${app}/Gone.tsx`, { waivers: { offline: 'No network' } });
    const orphan = run();
    assert.equal(orphan.status, 1, orphan.stdout);
    assert.match(
      orphan.stdout,
      /Gone\.cert\.json: waives .*Gone\.tsx, which does not exist/
    );
    rmSync(join(root, `${app}/Gone.cert.json`));
    declare(source, { gates: ['tests', 'a11y'], owner: 'x' });
    assert.match(run().stdout, /Banner\.cert\.json: unknown key owner/);
    declare(source, {});
    assert.match(run().stdout, /declares neither gates nor waivers/);
    declare(source, { gates: ['tests'], waivers: { rtl: '' } });
    assert.match(run().stdout, /waiver rtl needs a written reason/);
    // A branch still writing the retired central registry fails loudly.
    declare(source, { gates: ['tests', 'a11y'] });
    const shards = join(root, 'docs/design-system/component-certification.d');
    mkdirSync(shards, { recursive: true });
    writeFileSync(join(shards, 'late.json'), JSON.stringify({ gates: {} }));
    const legacy = run();
    assert.equal(legacy.status, 1, legacy.stdout);
    assert.match(
      legacy.stdout,
      /component-certification\.d\/late\.json: the central registry is retired/
    );
    rmSync(join(root, 'docs'), { recursive: true });
    declare(source, { gates: ['tests', 'a11y'] });
    assert.equal(run().status, 0);
  });

  it('gates and waives a component through its own declaration', () => {
    const run = () =>
      spawnSync(process.execPath, [cli, '--repo-root', root, '--gate'], {
        encoding: 'utf8',
      });
    const declaration = join(root, atoms, 'note.cert.json');
    writeFileSync(declaration, JSON.stringify({ gates: ['states'] }));
    const red = run();
    assert.equal(red.status, 1, red.stdout);
    assert.match(red.stdout, /note\.tsx \[states\] fail/);
    // A written waiver in the same file clears the unreachable states.
    writeFileSync(
      declaration,
      JSON.stringify({
        gates: ['states'],
        waivers: {
          'long-content': 'One fixed line',
          'rtl-overflow': 'No text',
        },
      })
    );
    const waived = run();
    assert.equal(waived.status, 0, waived.stdout);
    // A directory declaration gates every component under it.
    rmSync(declaration);
    writeFileSync(
      join(root, atoms, 'directory.cert.json'),
      JSON.stringify({ gates: ['states'] })
    );
    const dir = run();
    assert.equal(dir.status, 1, dir.stdout);
    assert.match(dir.stdout, /note\.tsx \[states\] fail/);
    write(
      'note.states.stories.tsx',
      'export const LongContent = {};\nexport const Rtl = {};\n'
    );
    assert.equal(run().status, 0);
  });
});

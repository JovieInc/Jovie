import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { auditStateDesign, findUndesignedStates } from './state-design.mjs';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});

const COMPONENT = 'apps/web/components/organisms/Example.tsx';
const OTHER = 'apps/web/components/organisms/Other.tsx';
const failed = (words, extra = '') =>
  `export const A = ({ error }) => <div>${extra}{error ? <p>${words}</p> : null}</div>;\n`;
const plain = 'export const A = () => <p>Your music is here</p>;\n';

/** Commit `before`, then `after`, and audit the second commit. */
function audit(before, after) {
  const root = mkdtempSync(join(tmpdir(), 'state-design-'));
  roots.push(root);
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
      { cwd: root, encoding: 'utf8' }
    ).trim();
  const save = files => {
    for (const [path, body] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      if (body === null) rmSync(join(root, path));
      else writeFileSync(join(root, path), body);
    }
    git('add', '-A');
    git('commit', '-qm', 'x', '--allow-empty', '--no-gpg-sign');
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q');
  const baseSha = save({
    'docs/design-system/layouts.json': '{"list":{}}',
    'docs/design-system/states.json': JSON.stringify({
      offline: {
        picture: 'docs/offline.jpg',
        approvedBy: 'Tim',
        approvedAt: '2026-12-26T15:44:19-08:00',
      },
    }),
    'docs/offline.jpg': 'x',
    ...before,
  });
  save(after);
  return auditStateDesign({
    repoRoot: root,
    baseSha,
    changedFiles: Object.keys(after).map(path => ({ path, status: 'M' })),
  });
}

describe('state design', () => {
  const blocked = [
    ['a new failure in an old component', failed('It did not load')],
    [
      'a wording map keyed by status, as "Confirm it’s you" was',
      "const LABELS: Record<ClaimStage, string> = { proof_needed: 'Confirm it’s you' };\n",
    ],
    [
      'an empty list',
      'export const A = ({ rows }) => rows.length === 0 && <p>Nothing here yet</p>;\n',
    ],
    [
      'an early return',
      'export function A({ isOffline }) { if (isOffline) return <p>You are offline now</p>; return null; }\n',
    ],
  ];
  for (const [name, source] of blocked)
    it(`blocks ${name}`, () => {
      const issues = audit({ [COMPONENT]: plain }, { [COMPONENT]: source });
      assert.match(issues[0], /Example\.tsx:1 adds a state with no design/);
    });

  it('blocks a new component, a second state, and an unknown design', () => {
    assert.match(
      audit({}, { [COMPONENT]: failed('It did not load') })[0],
      /adds a state with no design/
    );
    assert.match(
      audit(
        { [COMPONENT]: failed('It did not load') },
        {
          [COMPONENT]: failed(
            'It did not load',
            '{isOffline && <p>You are offline now</p>}'
          ),
        }
      )[0],
      /isOffline/
    );
    assert.match(
      audit(
        { [COMPONENT]: plain },
        {
          [COMPONENT]: failed('It did not load', '').replace(
            '<p>',
            '/* design: made-up */ <p>'
          ),
        }
      )[0],
      /unknown design "made-up"/
    );
    assert.match(
      audit(
        { [COMPONENT]: plain },
        {
          [COMPONENT]: "export const A = () => <StateNotice state='nope' />;\n",
        }
      )[0],
      /unknown design "nope"/
    );
  });

  it('passes a designed state, however it is named', () => {
    for (const source of [
      "export const A = ({ error }) => error ? <StateNotice state='offline' title='You are offline now' /> : null;\n",
      failed('It did not load').replace('<p>', '/* design: list */ <p>'),
    ])
      assert.deepEqual(
        audit({ [COMPONENT]: plain }, { [COMPONENT]: source }),
        []
      );
  });

  it('leaves what was already there alone: reworded, moved, or removed', () => {
    const old = failed('It did not load');
    assert.deepEqual(
      audit({ [COMPONENT]: old }, { [COMPONENT]: failed('That did not work') }),
      []
    );
    assert.deepEqual(
      audit({ [COMPONENT]: old }, { [COMPONENT]: null, [OTHER]: old }),
      []
    );
    assert.deepEqual(audit({ [COMPONENT]: old }, { [COMPONENT]: plain }), []);
  });

  it('refuses a design with no approved picture', () => {
    assert.match(
      audit(
        {},
        {
          'docs/design-system/states.json': JSON.stringify({
            offline: { approvedBy: 'Tim', approvedAt: '2026-12-26' },
          }),
        }
      )[0],
      /needs its approved picture/
    );
  });

  it('ignores tools, stories, button swaps and ordinary choices', () => {
    for (const path of [
      'apps/web/app/app/(shell)/admin/Example.tsx',
      'apps/web/components/organisms/Example.stories.tsx',
    ])
      assert.deepEqual(audit({}, { [path]: failed('It did not load') }), []);
    assert.deepEqual(
      findUndesignedStates(
        COMPONENT,
        "const A = () => <><b>{isPending ? 'Saving…' : 'Save'}</b>{isWide ? <p>All of your songs</p> : null}</>;",
        new Set()
      ).found,
      []
    );
  });
});

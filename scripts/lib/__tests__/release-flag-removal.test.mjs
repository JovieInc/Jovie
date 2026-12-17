import { describe, expect, it } from 'vitest';
import {
  applyRemoval,
  branchFor,
  legacyPaydown,
  removalBody,
} from '../../release-flag-sweep.mjs';
import {
  inlineCodeFlag,
  removeCodeFlagDeclaration,
  removeLedgerEntry,
} from '../release-flag-removal.mjs';

const IMPORT = "import { isCodeFlagEnabled } from '@/lib/flags/code-flags';\n";
const inline = (body, value, name = 'NEW_SURFACE') =>
  inlineCodeFlag(`${IMPORT}${body}`, 'surface.ts', name, value);

describe('release flag removal codemod', () => {
  it('folds an early return guard and drops the unused import', () => {
    const result = inline(
      [
        'export function handle() {',
        "  if (!isCodeFlagEnabled('NEW_SURFACE')) return unavailable();",
        '  return serve();',
        '}',
      ].join('\n'),
      true
    );
    expect(result.leftovers).toEqual([]);
    expect(result.text).not.toContain('isCodeFlagEnabled');
    expect(result.text).not.toContain('unavailable');
    expect(result.text).toContain('return serve();');
  });

  it('keeps only the surviving path and drops code after a taken return', () => {
    const result = inline(
      [
        'export function sweep() {',
        "  if (!isCodeFlagEnabled('NEW_SURFACE')) {",
        '    return skipped();',
        '  }',
        '  return work();',
        '}',
      ].join('\n'),
      false
    );
    expect(result.leftovers).toEqual([]);
    expect(result.text).toContain('return skipped();');
    expect(result.text).not.toContain('work()');
  });

  it('folds ternaries, logical operands and else branches', () => {
    const result = inline(
      [
        "const slides = isCodeFlagEnabled('NEW_SURFACE') ? deck() : core();",
        "const both = isCodeFlagEnabled('NEW_SURFACE') && ready();",
        "if (isCodeFlagEnabled('NEW_SURFACE')) {",
        '  on();',
        '} else {',
        '  off();',
        '}',
      ].join('\n'),
      true
    );
    expect(result.leftovers).toEqual([]);
    expect(result.text).toContain('const slides = deck();');
    expect(result.text).toContain('const both = ready();');
    expect(result.text).toContain('on();');
    expect(result.text).not.toContain('off()');
  });

  it('keeps a block that declares bindings so scopes do not collide', () => {
    const result = inline(
      [
        "if (isCodeFlagEnabled('NEW_SURFACE')) {",
        '  const value = 1;',
        '  use(value);',
        '}',
      ].join('\n'),
      true
    );
    expect(result.text).toContain('{\n  const value = 1;');
  });

  it('writes a plain literal where the value is used directly', () => {
    const result = inline(
      "export const enabled = () => isCodeFlagEnabled('NEW_SURFACE');",
      false
    );
    expect(result.leftovers).toEqual([]);
    expect(result.text).toContain('export const enabled = () => false;');
  });

  it('leaves other flags and other imports alone', () => {
    const result = inlineCodeFlag(
      [
        "import { CODE_FLAGS, isCodeFlagEnabled } from '@/lib/flags/code-flags';",
        "if (isCodeFlagEnabled('NEW_SURFACE') && isCodeFlagEnabled('OTHER')) go();",
      ].join('\n'),
      'surface.ts',
      'NEW_SURFACE',
      true
    );
    expect(result.text).toContain(
      "import { CODE_FLAGS, isCodeFlagEnabled } from '@/lib/flags/code-flags';"
    );
    expect(result.text).toContain("if (isCodeFlagEnabled('OTHER')) go();");
  });

  it('deliberate red: reports indirect references it cannot prove safe', () => {
    const result = inline(
      [
        "const FLAG = 'NEW_SURFACE';",
        'export const on = () => isCodeFlagEnabled(FLAG);',
        "process.env.FEATURE_NEW_SURFACE = 'true';",
      ].join('\n'),
      true
    );
    expect(result.leftovers).toEqual([
      'line 2: reference to NEW_SURFACE',
      'line 4: reference to NEW_SURFACE',
    ]);
  });

  it('deliberate red: reports a value it could not fold', () => {
    const result = inline(
      "if (ready() && isCodeFlagEnabled('NEW_SURFACE')) go();",
      true
    );
    expect(result.leftovers).toEqual([
      'line 1: flag value the codemod could not fold',
    ]);
  });

  it('removes a declaration with the comment above it', () => {
    const text = [
      'export const CODE_FLAGS = {',
      '  A: false,',
      '  // Launch of the new surface.',
      '  // FEATURE_NEW_SURFACE=false rolls back.',
      '  NEW_SURFACE: true,',
      '  Z: false,',
      '} as const;',
    ].join('\n');
    expect(removeCodeFlagDeclaration(text, 'NEW_SURFACE')).toBe(
      [
        'export const CODE_FLAGS = {',
        '  A: false,',
        '  Z: false,',
        '} as const;',
      ].join('\n')
    );
    expect(removeCodeFlagDeclaration(text, 'MISSING')).toBeNull();
    expect(
      removeLedgerEntry(
        { flags: [{ name: 'NEW_SURFACE' }, { name: 'B' }] },
        'NEW_SURFACE'
      )
    ).toEqual({ flags: [{ name: 'B' }] });
  });
});

describe('release flag sweep', () => {
  const CODE = [
    'export const CODE_FLAGS = {',
    '  NEW_SURFACE: false,',
    '} as const;',
  ].join('\n');

  function tree(files) {
    const state = new Map(Object.entries(files));
    return {
      state,
      read: path => state.get(path),
      write: (path, text) => state.set(path, text),
      mentions: () =>
        [...state.keys()].filter(path => path.startsWith('apps/web/app/')),
    };
  }

  it('removes the declaration, ledger entry and call sites for an expired flag', () => {
    const fs = tree({
      'apps/web/lib/flags/code-flags.ts': CODE,
      'canon/release-flags.json': JSON.stringify({
        flags: [{ name: 'NEW_SURFACE' }],
        legacy: [],
      }),
      'apps/web/app/route.ts': `${IMPORT}export const open = () => isCodeFlagEnabled('NEW_SURFACE');\n`,
    });
    const result = applyRemoval('NEW_SURFACE', true, fs);
    expect(result.leftovers).toEqual([]);
    expect(result.files).toEqual([
      'apps/web/lib/flags/code-flags.ts',
      'apps/web/app/route.ts',
      'canon/release-flags.json',
    ]);
    expect(fs.state.get('apps/web/app/route.ts')).toBe(
      'export const open = () => true;\n'
    );
    expect(JSON.parse(fs.state.get('canon/release-flags.json')).flags).toEqual(
      []
    );
  });

  it('deliberate red: hands a removal it cannot prove to a repair job', () => {
    const fs = tree({
      'apps/web/lib/flags/code-flags.ts': CODE,
      'canon/release-flags.json': JSON.stringify({ flags: [], legacy: [] }),
      'apps/web/app/route.ts': "const FLAG = 'NEW_SURFACE';\n",
    });
    expect(applyRemoval('NEW_SURFACE', true, fs).leftovers).toEqual([
      'apps/web/app/route.ts line 1: reference to NEW_SURFACE',
    ]);
  });

  it('names one branch per flag and writes a publishable body', () => {
    expect(branchFor('NEW_SURFACE')).toBe('release-flag-removal/new-surface');
    const body = removalBody(
      {
        name: 'NEW_SURFACE',
        value: true,
        reason: 'expired 2027-01-07',
        issue: 'JOV-1',
      },
      ['apps/web/app/route.ts']
    );
    expect(body).toContain('Refs JOV-1');
    expect(body).toContain('## Guardrail');
    expect(body).toContain('<!-- jovie-auto-ready: on-green -->');
  });

  it('keeps one paydown job for the legacy flags', () => {
    expect(legacyPaydown({ legacy: [] })).toBeNull();
    expect(
      legacyPaydown({ legacy: [{ name: 'A' }, { name: 'B' }] })
    ).toMatchObject({
      fingerprint: 'release-flag-legacy-paydown',
      detail: expect.stringContaining('Remaining: A, B.'),
    });
  });
});

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BASELINE_SCHEMA_VERSION,
  compareWithBaseline,
  compilerRunHasParseableDiagnostics,
  describeUnusableCompilerRun,
  evaluateTypecheckBaseline,
  hasUnparseableTscFailure,
  isSupportedTypecheckNode,
  parseTscOutput,
  unknownJsonPropertyRepair,
} from '../../typecheck-scripts.mjs';
import { optionalDestructuredDependencyRepair } from '../optional-destructured-dependency-repair.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');

/** Build the ErrorCounts Map shape used by the runner. */
function counts(entries) {
  return new Map(
    Object.entries(entries).map(([file, byCode]) => [
      file,
      new Map(Object.entries(byCode)),
    ])
  );
}

describe('scripts-typecheck: parseTscOutput', () => {
  it('counts errors per (file, code) and normalizes paths repo-relative', () => {
    const output = [
      `${REPO_ROOT}/scripts/a.mjs(3,10): error TS2305: Module '"node:fs"' has no exported member 'chdirSync'.`,
      `${REPO_ROOT}/scripts/a.mjs(9,5): error TS2305: Module '"node:path"' has no exported member 'nope'.`,
      `${REPO_ROOT}/scripts/b.mjs(1,1): error TS2339: Property 'x' does not exist.`,
      "error TS2688: Cannot find type definition file for 'node'.",
      '  The file is in the program because:',
      '    Entry point of type library',
    ].join('\n');
    const { counts: parsed, globalErrors } = parseTscOutput(output);

    expect(parsed.get('scripts/a.mjs')?.get('TS2305')).toBe(2);
    expect(parsed.get('scripts/b.mjs')?.get('TS2339')).toBe(1);
    expect(globalErrors).toHaveLength(1);
    expect(globalErrors[0]).toContain('TS2688');
  });

  it('handles tsc output with no errors', () => {
    const { counts: parsed, globalErrors } = parseTscOutput('');
    expect(parsed.size).toBe(0);
    expect(globalErrors).toHaveLength(0);
  });
});

describe('scripts-typecheck: unknown JSON property repair', () => {
  it('names the checkJs json() repair only for TS2339 on unknown', () => {
    expect(
      unknownJsonPropertyRepair([
        "scripts/ci/neon-orphan-reaper.mjs(174,24): error TS2339: Property 'branches' does not exist on type 'unknown'.",
      ])
    ).toContain('response.json()');
    expect(
      unknownJsonPropertyRepair([
        "scripts/a.mjs(1,1): error TS2339: Property 'x' does not exist on type 'Foo'.",
      ])
    ).toBeNull();
    expect(unknownJsonPropertyRepair([])).toBeNull();
  });

  it('names the envelope mock repair for TS2322 against NeonJsonEnvelope', () => {
    expect(
      unknownJsonPropertyRepair([
        "apps/web/tests/unit/ci/neon-branch-guard.test.ts(232,7): error TS2322: Type 'Mock<...>' is not assignable to type '((url: string) => Promise<NeonJsonEnvelope | null>) | undefined'.",
      ])
    ).toContain('unknown[]');
    expect(
      unknownJsonPropertyRepair([
        "apps/web/tests/unit/ci/neon-branch-guard.test.ts(1,1): error TS2322: Type 'string' is not assignable to type 'number'.",
      ])
    ).toBeNull();
  });
});

describe('scripts-typecheck: compilerRunHasParseableDiagnostics', () => {
  it('treats a clean status-0 compile as authoritative even with an empty parse', () => {
    expect(
      compilerRunHasParseableDiagnostics({
        status: 0,
        counts: new Map(),
        globalErrors: [],
      })
    ).toBe(true);
  });

  it('treats parseable file or global diagnostics as authoritative on a nonzero exit', () => {
    expect(
      compilerRunHasParseableDiagnostics({
        status: 1,
        counts: counts({ 'scripts/a.mjs': { TS2305: 1 } }),
        globalErrors: [],
      })
    ).toBe(true);
    expect(
      compilerRunHasParseableDiagnostics({
        status: 1,
        counts: new Map(),
        globalErrors: [
          "error TS2688: Cannot find type definition file for 'node'.",
        ],
      })
    ).toBe(true);
  });

  it('rejects a nonzero compiler exit with no parseable TypeScript diagnostics', () => {
    expect(
      compilerRunHasParseableDiagnostics({
        status: 1,
        counts: new Map(),
        globalErrors: [],
      })
    ).toBe(false);
    expect(
      compilerRunHasParseableDiagnostics({
        status: 137,
        counts: new Map(),
        globalErrors: [],
      })
    ).toBe(false);
    expect(isSupportedTypecheckNode('v24.21.0')).toBe(true);
    expect(isSupportedTypecheckNode('v22.23.2')).toBe(false);
    expect(isSupportedTypecheckNode('v20.19.0')).toBe(false);
    expect(
      describeUnusableCompilerRun({
        status: 1,
        output: '',
        prefix: 'web-test-typecheck',
      })
    ).toContain('without parseable TypeScript diagnostics');
  });
});

describe('scripts-typecheck: compareWithBaseline', () => {
  it('passes when current errors exactly match the baseline', () => {
    const current = counts({ 'scripts/a.mjs': { TS2305: 1, TS2339: 2 } });
    const baseline = {
      files: { 'scripts/a.mjs': { TS2305: 1, TS2339: 2 } },
    };
    const result = compareWithBaseline(current, baseline);
    expect(result.ok).toBe(true);
    expect(result.newErrors).toHaveLength(0);
    expect(result.staleEntries).toHaveLength(0);
  });

  it('fails on an error in a file not present in the baseline (chdirSync class)', () => {
    const current = counts({ 'scripts/new-monitor.mjs': { TS2305: 1 } });
    const result = compareWithBaseline(current, { files: {} });
    expect(result.ok).toBe(false);
    expect(result.newErrors).toEqual([
      {
        file: 'scripts/new-monitor.mjs',
        code: 'TS2305',
        count: 1,
        baseline: 0,
      },
    ]);
  });

  it('fails when a (file, code) count grows beyond the baseline', () => {
    const current = counts({ 'scripts/a.mjs': { TS2305: 2 } });
    const baseline = { files: { 'scripts/a.mjs': { TS2305: 1 } } };
    const result = compareWithBaseline(current, baseline);
    expect(result.ok).toBe(false);
    expect(result.newErrors).toEqual([
      { file: 'scripts/a.mjs', code: 'TS2305', count: 2, baseline: 1 },
    ]);
  });

  it('passes with stale entries reported when errors shrink below the baseline', () => {
    const current = counts({ 'scripts/a.mjs': { TS2305: 1 } });
    const baseline = {
      files: {
        'scripts/a.mjs': { TS2305: 1 },
        'scripts/fixed.mjs': { TS2339: 3 },
      },
    };
    const result = compareWithBaseline(current, baseline);
    expect(result.ok).toBe(true);
    expect(result.newErrors).toHaveLength(0);
    expect(result.staleEntries).toEqual([
      { file: 'scripts/fixed.mjs', code: 'TS2339', count: 0, baseline: 3 },
    ]);
  });
});

describe('scripts-typecheck: compiler execution contract', () => {
  it('rejects a nonzero compiler exit with no parseable diagnostics', () => {
    expect(
      hasUnparseableTscFailure({
        status: 1,
        counts: counts({}),
        globalErrors: [],
      })
    ).toBe(true);
  });

  it('accepts a clean compiler exit and ordinary type-error diagnostics', () => {
    expect(
      hasUnparseableTscFailure({
        status: 0,
        counts: counts({}),
        globalErrors: [],
      })
    ).toBe(false);
    expect(
      hasUnparseableTscFailure({
        status: 2,
        counts: counts({ 'scripts/a.mjs': { TS2305: 1 } }),
        globalErrors: [],
      })
    ).toBe(false);
  });
});

describe('scripts-typecheck: lane contract', () => {
  it('baseline file is valid, totals match, counts positive', () => {
    const baseline = JSON.parse(
      readFileSync(
        resolve(REPO_ROOT, 'scripts/typecheck-baseline.json'),
        'utf8'
      )
    );
    expect(baseline.schemaVersion).toBe(BASELINE_SCHEMA_VERSION);
    expect(baseline.files).toBeTypeOf('object');
    let sum = 0;
    for (const [file, byCode] of Object.entries(baseline.files)) {
      // Keys are repo-root-relative. Besides scripts/ itself, files imported
      // by scripts/ (e.g. apps/web/scripts/*, .github/scripts/*) are covered
      // as part of the dependency graph.
      expect(file.startsWith('/')).toBe(false);
      expect(file.split('/')).not.toContain('..');
      for (const [code, count] of Object.entries(byCode)) {
        expect(code).toMatch(/^TS\d+$/);
        expect(Number.isInteger(count) && count > 0).toBe(true);
        sum += count;
      }
    }
    expect(baseline.totalErrors).toBe(sum);
  });

  it('scripts/tsconfig.json covers every script extension selected by CI', () => {
    // tsconfig.json is JSONC (header comments); strip // lines before parse.
    const raw = readFileSync(
      resolve(REPO_ROOT, 'scripts/tsconfig.json'),
      'utf8'
    );
    const stripped = raw
      .split('\n')
      .filter(line => !line.trim().startsWith('//'))
      .join('\n');
    const config = JSON.parse(stripped);
    expect(config.compilerOptions.allowJs).toBe(true);
    expect(config.compilerOptions.checkJs).toBe(true);
    expect(config.compilerOptions.noEmit).toBe(true);
    expect(config.include).toEqual(
      expect.arrayContaining(['**/*.ts', '**/*.mts', '**/*.mjs', '**/*.cts'])
    );
  });

  it('ci-fast lanes include the scripts-typecheck lane wired to the package script', () => {
    const lanes = readFileSync(
      resolve(REPO_ROOT, 'scripts/ci-fast-lanes.mjs'),
      'utf8'
    );
    expect(lanes).toContain("id: 'scripts-typecheck'");
    expect(lanes).toContain('pnpm run typecheck:scripts');

    const pkg = JSON.parse(
      readFileSync(resolve(REPO_ROOT, 'package.json'), 'utf8')
    );
    expect(pkg.scripts['typecheck:scripts']).toBe(
      'node scripts/typecheck-scripts.mjs'
    );
    expect(pkg.scripts['typecheck:scripts:update']).toContain(
      '--update-baseline'
    );
  });
});

describe('scripts-typecheck: fail closed before baseline write (JOV-5450)', () => {
  const temporaryDirectories = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const directory of temporaryDirectories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  const sentinelBaseline = {
    schemaVersion: BASELINE_SCHEMA_VERSION,
    tool: 'scripts/typecheck-scripts.mjs',
    generatedAt: '2026-01-01T00:00:00.000Z',
    totalErrors: 3,
    files: { 'scripts/a.mjs': { TS2305: 3 } },
  };

  function makeBaselineDir() {
    const directory = mkdtempSync(
      resolve(tmpdir(), 'jovie-typecheck-baseline-')
    );
    temporaryDirectories.push(directory);
    const baselineFile = resolve(directory, 'baseline.json');
    writeFileSync(
      baselineFile,
      `${JSON.stringify(sentinelBaseline, null, 2)}\n`
    );
    return { directory, baselineFile };
  }

  function captureEvaluate(options) {
    const exits = [];
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    evaluateTypecheckBaseline({
      prefix: 'scripts-typecheck',
      tsconfig: resolve(options.directory, 'tsconfig.json'),
      updateCommand: 'pnpm run typecheck:scripts:update',
      nodeVersion: 'v24.21.0',
      exit: code => {
        exits.push(code);
      },
      ...options,
    });
    return {
      exits,
      errors: errorSpy.mock.calls.map(call => call.join(' ')).join('\n'),
      logs: logSpy.mock.calls.map(call => call.join(' ')).join('\n'),
    };
  }

  it('deliberate-red: missing compiler does not write a zero-error baseline', () => {
    const { directory, baselineFile } = makeBaselineDir();
    const result = captureEvaluate({
      directory,
      baselineFile,
      updateMode: true,
      tscEntrypoint: resolve(directory, 'missing-tsc'),
    });
    expect(result.exits).toEqual([1]);
    expect(result.errors).toContain('without parseable TypeScript diagnostics');
    expect(result.errors).toContain('false zero-error baseline');
    expect(JSON.parse(readFileSync(baselineFile, 'utf8'))).toEqual(
      sentinelBaseline
    );
  });

  it('deliberate-red: nonzero compiler execution with no diagnostics does not write a baseline', () => {
    const { directory, baselineFile } = makeBaselineDir();
    const result = captureEvaluate({
      directory,
      baselineFile,
      updateMode: true,
      runTsc: () => ({
        status: 1,
        output: 'FATAL ERROR: Reached heap limit Allocation failed\n',
      }),
    });
    expect(result.exits).toEqual([1]);
    expect(result.errors).toContain(
      'compiler exited 1 without parseable TypeScript diagnostics'
    );
    expect(result.errors).not.toContain('baseline is stale');
    expect(JSON.parse(readFileSync(baselineFile, 'utf8'))).toEqual(
      sentinelBaseline
    );
  });

  it('check mode fails closed on a crashed compiler instead of asking to shrink', () => {
    const { directory, baselineFile } = makeBaselineDir();
    const result = captureEvaluate({
      directory,
      baselineFile,
      updateMode: false,
      runTsc: () => ({ status: 137, output: '' }),
    });
    expect(result.exits).toEqual([1]);
    expect(result.errors).toContain('without parseable TypeScript diagnostics');
    expect(result.errors).not.toContain('baseline is stale');
    expect(JSON.parse(readFileSync(baselineFile, 'utf8'))).toEqual(
      sentinelBaseline
    );
  });

  it('refuses to write a baseline on a non-Node-24 runtime', () => {
    const { directory, baselineFile } = makeBaselineDir();
    const result = captureEvaluate({
      directory,
      baselineFile,
      updateMode: true,
      nodeVersion: 'v20.19.0',
      runTsc: () => ({ status: 0, output: '' }),
    });
    expect(result.exits).toEqual([1]);
    expect(result.errors).toContain('real Node 24 compiler run is required');
    expect(JSON.parse(readFileSync(baselineFile, 'utf8'))).toEqual(
      sentinelBaseline
    );
  });

  it('prints the unknown-json repair when TS2339 on unknown exceeds the baseline', () => {
    const { directory, baselineFile } = makeBaselineDir();
    writeFileSync(
      baselineFile,
      `${JSON.stringify({
        schemaVersion: BASELINE_SCHEMA_VERSION,
        tool: 'scripts/typecheck-scripts.mjs',
        generatedAt: '2026-01-01T00:00:00.000Z',
        totalErrors: 0,
        files: {},
      })}\n`
    );
    const result = captureEvaluate({
      directory,
      baselineFile,
      updateMode: false,
      runTsc: () => ({
        status: 2,
        output:
          "scripts/ci/neon-orphan-reaper.mjs(174,24): error TS2339: Property 'branches' does not exist on type 'unknown'.\n",
      }),
    });
    expect(result.exits).toEqual([1]);
    expect(result.errors).toContain('response.json()');
    expect(result.errors).toContain(
      'Do not grow scripts/typecheck-baseline.json'
    );
  });

  it('diagnoses an omitted dependency and accepts an explicit default with the real compiler', () => {
    const { directory, baselineFile } = makeBaselineDir();
    const baseline = readFileSync(baselineFile, 'utf8');
    writeFileSync(
      resolve(directory, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          allowJs: true,
          checkJs: true,
          noEmit: true,
          strict: false,
          skipLibCheck: true,
          target: 'es2022',
          types: [],
        },
        files: ['dependency.mjs'],
      })
    );
    const fixture = resolve(directory, 'dependency.mjs');
    const source = [
      'function enroll({ github, repository }) {',
      '  return github ?? repository;',
      '}',
      "enroll({ repository: 'example' });",
    ].join('\n');
    writeFileSync(fixture, source);
    const red = captureEvaluate({ directory, baselineFile, updateMode: false });
    expect(red.exits).toEqual([1]);
    expect(red.errors).toContain("Property 'github' is missing");
    expect(red.errors).toContain('github = undefined');
    expect(readFileSync(baselineFile, 'utf8')).toBe(baseline);
    vi.restoreAllMocks();

    writeFileSync(
      fixture,
      source.replace('{ github,', '{ github = undefined,')
    );
    const green = captureEvaluate({
      directory,
      baselineFile,
      updateMode: false,
    });
    expect(green.errors).toBe('');
    expect(green.exits).toEqual([0]);
    expect(readFileSync(baselineFile, 'utf8')).toBe(baseline);
  });

  it.each([
    [
      'a value type mismatch',
      [
        "scripts/a.mjs(1,1): error TS2345: Argument of type '{ github: string; }' is not assignable to parameter of type '{ github: number; }'.",
        "  Types of property 'github' are incompatible.",
        "    Type 'string' is not assignable to type 'number'.",
      ],
    ],
    [
      'an explicitly named dependency contract',
      [
        "scripts/a.mjs(1,1): error TS2345: Argument of type '{}' is not assignable to parameter of type 'RequiredOptions'.",
        "  Property 'github' is missing in type '{}' but required in type 'RequiredOptions'.",
      ],
    ],
    [
      'details that belong to a different diagnostic',
      [
        "scripts/a.mjs(1,1): error TS2345: Argument of type '{}' is not assignable to parameter of type '{ github: any; }'.",
        "scripts/a.mjs(2,1): error TS2322: Type '{}' is not assignable to type '{ github: any; }'.",
        "  Property 'github' is missing in type '{}' but required in type '{ github: any; }'.",
      ],
    ],
  ])('does not suggest an optional binding for %s', (_name, output) => {
    const { lines } = parseTscOutput(output.join('\n'));
    expect(
      optionalDestructuredDependencyRepair([...lines.values()].flat())
    ).toBeNull();
  });

  it.each([
    {
      name: 'object/count',
      rows: `const event = { reason: 'manual' };
const cases = [[event, 1], [event, 3]];
for (const [event, count] of cases) {
  Array.from({ length: count }, () => ({ ...event }));
}
`,
      annotation: 'Array<[typeof event, number]>',
      diagnostics: ['TS2769', 'TS2698'],
    },
    {
      name: 'pattern/reason',
      rows: `const cases = [[/typecheck/, 'hosted CI']];
for (const [pattern, reason] of cases) {
  if (pattern.test('pnpm typecheck')) reason.toUpperCase();
}
`,
      annotation: 'ReadonlyArray<readonly [RegExp, string]>',
      diagnostics: ['TS2339'],
    },
  ])(
    'diagnoses $name rows and accepts a tuple annotation with the real compiler',
    ({ rows, annotation, diagnostics }) => {
      const { directory, baselineFile } = makeBaselineDir();
      const baseline = JSON.stringify({
        schemaVersion: BASELINE_SCHEMA_VERSION,
        totalErrors: 0,
        files: {},
      });
      writeFileSync(baselineFile, baseline);
      writeFileSync(
        resolve(directory, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            allowJs: true,
            checkJs: true,
            noEmit: true,
            skipLibCheck: true,
            target: 'es2022',
            types: [],
          },
          files: ['table.mjs'],
        })
      );
      const fixture = resolve(directory, 'table.mjs');
      writeFileSync(fixture, rows);
      const red = captureEvaluate({
        directory,
        baselineFile,
        updateMode: false,
      });
      expect(red.exits).toEqual([1]);
      for (const diagnostic of diagnostics)
        expect(red.errors).toContain(diagnostic);
      expect(red.errors).toContain('JSDoc tuple');
      expect(readFileSync(baselineFile, 'utf8')).toBe(baseline);
      vi.restoreAllMocks();

      writeFileSync(
        fixture,
        rows.replace(
          'const cases =',
          `/** @type {${annotation}} */\nconst cases =`
        )
      );
      const green = captureEvaluate({
        directory,
        baselineFile,
        updateMode: false,
      });
      expect(green.exits).toEqual([0]);
      expect(green.errors).toBe('');
      expect(readFileSync(baselineFile, 'utf8')).toBe(baseline);
    }
  );

  it.each([
    [
      'TS2769 alone',
      'scripts/a.mjs(1,1): error TS2769: No overload matches this call.',
    ],
    [
      'TS2698 alone',
      'scripts/a.mjs(1,1): error TS2698: Spread types may only be created from object types.',
    ],
    [
      'unrelated files',
      'scripts/a.mjs(1,1): error TS2769: No overload matches this call.\nscripts/b.mjs(2,1): error TS2698: Spread types may only be created from object types.',
    ],
  ])('does not suggest a tuple repair for %s', (_name, output) => {
    const { directory, baselineFile } = makeBaselineDir();
    const result = captureEvaluate({
      directory,
      baselineFile,
      updateMode: false,
      runTsc: () => ({ status: 2, output }),
    });
    expect(result.exits).toEqual([1]);
    expect(result.errors).not.toContain('JSDoc tuple');
  });

  it('writes a shrink only after a real compiler produces parseable diagnostics', () => {
    const { directory, baselineFile } = makeBaselineDir();
    const output = `${REPO_ROOT}/scripts/a.mjs(3,10): error TS2305: Module '"node:fs"' has no exported member 'chdirSync'.`;
    const result = captureEvaluate({
      directory,
      baselineFile,
      updateMode: true,
      pretty: true,
      runTsc: () => ({ status: 1, output }),
    });
    expect(result.exits).toEqual([0]);
    const written = JSON.parse(readFileSync(baselineFile, 'utf8'));
    expect(written.totalErrors).toBe(1);
    expect(written.files).toEqual({ 'scripts/a.mjs': { TS2305: 1 } });
    expect(written.files['scripts/a.mjs'].TS2305).toBeLessThan(
      sentinelBaseline.files['scripts/a.mjs'].TS2305
    );
  });
});

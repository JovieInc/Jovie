import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { parseTscOutput } from '../../typecheck-scripts.mjs';
import { optionalDestructuredDependencyRepair } from '../optional-destructured-dependency-repair.mjs';

it('diagnoses an omitted dependency and accepts an explicit default with the real compiler', () => {
  const directory = mkdtempSync(
    resolve(tmpdir(), 'scripts-optional-dependency-')
  );
  try {
    const baselineFile = resolve(directory, 'baseline.json');
    const baseline = JSON.stringify({
      schemaVersion: 1,
      totalErrors: 0,
      files: {},
    });
    writeFileSync(baselineFile, baseline);
    const tsconfig = resolve(directory, 'tsconfig.json');
    writeFileSync(
      tsconfig,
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
    const runner = resolve(import.meta.dirname, '../../typecheck-scripts.mjs');
    const run = () =>
      spawnSync(process.execPath, [runner], {
        encoding: 'utf8',
        env: {
          ...process.env,
          SCRIPTS_TYPECHECK_TSCONFIG_PATH: tsconfig,
          SCRIPTS_TYPECHECK_BASELINE_PATH: baselineFile,
        },
      });

    writeFileSync(fixture, source);
    const red = run();
    expect(red.status).toBe(1);
    expect(red.stderr).toContain("Property 'github' is missing");
    expect(red.stderr).toContain('github = undefined');
    expect(readFileSync(baselineFile, 'utf8')).toBe(baseline);

    writeFileSync(
      fixture,
      source.replace('{ github,', '{ github = undefined,')
    );
    const green = run();
    expect(green.stderr).toBe('');
    expect(green.status).toBe(0);
    expect(readFileSync(baselineFile, 'utf8')).toBe(baseline);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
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

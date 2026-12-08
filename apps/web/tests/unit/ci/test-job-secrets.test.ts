import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { getIsolatedBranchTarget } from '../../../../../scripts/ci/claim-test-isolation.mjs';

const root = resolve(import.meta.dirname, '../../../../..');
const read = (file: string) => readFileSync(resolve(root, file), 'utf8');

function credentialSkips(text: string): number[] {
  const source = ts.createSourceFile(
    'spec.ts',
    text,
    ts.ScriptTarget.Latest,
    true
  );
  const bindings = new Map<string, ts.Node[]>();
  const bind = (name: string, value: ts.Node) =>
    bindings.set(name, [...(bindings.get(name) ?? []), value]);
  const collect = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    )
      bind(node.name.text, node.initializer);
    if (ts.isFunctionDeclaration(node) && node.name && node.body)
      bind(node.name.text, node.body);
    if (ts.isImportSpecifier(node) && node.propertyName)
      bind(node.name.text, node.propertyName);
    ts.forEachChild(node, collect);
  };
  collect(source);
  const credential =
    /(?:CLERK|CREDENTIAL|PASSWORD|USERNAME|USER_ID|SECRET|TOKEN|_KEY\b|DATABASE_URL|AUTH.*SETUP)/i;
  const depends = (node: ts.Node, seen = new Set<string>()): boolean => {
    if (ts.isStringLiteralLike(node)) return false;
    if (ts.isIdentifier(node)) {
      if (
        /^has.*(?:Credentials|AuthConfiguration|AuthForRoute)$/i.test(node.text)
      )
        return true;
      if (!seen.has(node.text)) {
        const next = new Set([...seen, node.text]);
        if (bindings.get(node.text)?.some(value => depends(value, next)))
          return true;
      }
    }
    if (
      (ts.isPropertyAccessExpression(node) ||
        ts.isElementAccessExpression(node)) &&
      node.expression.getText(source) === 'process.env'
    ) {
      const key = ts.isPropertyAccessExpression(node)
        ? node.name.text
        : (node.argumentExpression?.getText(source) ?? '');
      if (credential.test(key)) return true;
    }
    return (
      ts.forEachChild(node, child => depends(child, seen) || undefined) === true
    );
  };
  const violations: number[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'skip'
    ) {
      let gated = node.arguments[0] ? depends(node.arguments[0]) : false;
      for (let parent = node.parent; parent; parent = parent.parent) {
        if (ts.isIfStatement(parent) && depends(parent.expression))
          gated = true;
      }
      if (gated)
        violations.push(
          source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
        );
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return violations;
}

function specs(dir: string): string[] {
  return readdirSync(resolve(root, dir), { withFileTypes: true }).flatMap(
    entry => {
      const file = `${dir}/${entry.name}`;
      return entry.isDirectory()
        ? specs(file)
        : entry.name.endsWith('.spec.ts')
          ? [file]
          : [];
    }
  );
}

describe('test jobs require isolated credentials and executable auth coverage (JOV-17062)', () => {
  it.each([
    'ci',
    'e2e-full-matrix',
    'nightly-tests',
    'claim-checkout-dogfood',
    'visual-regression',
    'golden-path',
  ])(
    '%s never receives main database logins or retired Clerk secrets',
    name => {
      const workflow = read(`.github/workflows/${name}.yml`);
      expect(workflow).not.toMatch(
        /secrets\.(?:DATABASE_URL(?:_MAIN)?|E2E_\w*CLERK\w*)\b/
      );
      expect(workflow).not.toMatch(/credential_(?:source|fallback)_url:/);
    }
  );

  it('rejects direct credential skips, enclosing branches, and helper/variable aliases', () => {
    const skipCall = ['test', 'skip'].join('.');
    for (const text of [
      `${skipCall}(!process.env.E2E_PASSWORD, 'missing');`,
      `if (!process.env['E2E_API_KEY']) { ${skipCall}(); }`,
      'const configured = () => Boolean(process.env.E2E_TOKEN); const ready = configured(); if (!ready) testInfo.skip();',
      `import { hasClerkCredentials as ready } from './auth'; ${skipCall}(!ready());`,
    ])
      expect(credentialSkips(text)).toHaveLength(1);
    expect(
      credentialSkips(
        `${skipCall}(process.env.E2E_FAST_ITERATION === '1', 'slow lane'); const example = '${skipCall}(!process.env.PASSWORD)';`
      )
    ).toEqual([]);
  });

  it('never silently skips an e2e spec because credential configuration is absent', () => {
    const violations = specs('apps/web/tests/e2e').flatMap(file =>
      credentialSkips(read(file)).map(line => `${file}:${line}`)
    );
    expect(violations).toEqual([]);
  });
});

describe('run-owned Neon connection handoff', () => {
  const action = load(
    read('.github/actions/resolve-neon-database-url/action.yml')
  ) as { runs: { steps: { run: string }[] } };
  const fixturePassword = 'fixture%40password';
  const url = `postgresql://branch-role:${fixturePassword}@ep-fixture.us-east-2.aws.neon.tech/neondb?sslmode=require`;
  function resolveUrl(
    candidate: string,
    fallback = '',
    artifact?: Record<string, string>
  ) {
    const dir = mkdtempSync(join(tmpdir(), 'jov-17062-neon-'));
    try {
      const output = join(dir, 'output');
      writeFileSync(output, '');
      const file = join(dir, 'connection.json');
      if (artifact) writeFileSync(file, JSON.stringify(artifact));
      const result = spawnSync('bash', ['-e', '-c', action.runs.steps[0].run], {
        env: {
          ...process.env,
          INPUT_CANDIDATE: candidate,
          INPUT_FALLBACK_CANDIDATE: fallback,
          INPUT_CONNECTION_FILE: artifact ? file : '',
          INPUT_CANDIDATE_JSON_KEY: 'db_url_pooled',
          INPUT_FALLBACK_JSON_KEY: 'db_url',
          GITHUB_OUTPUT: output,
        },
        encoding: 'utf8',
      });
      return {
        status: result.status,
        output: readFileSync(output, 'utf8'),
        log: result.stdout + result.stderr,
      };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  it('preserves branch URI credentials byte-for-byte without writing them to the log', () => {
    const result = resolveUrl(url);
    expect(result.status).toBe(0);
    expect(result.output).toBe(`database_url=${url}\n`);
    expect(result.log).not.toContain('fixture%40password');
  });
  it('prefers authoritative file credentials over masked action outputs', () => {
    const result = resolveUrl(url.replace('fixture%40password', '***'), '', {
      db_url_pooled: url,
    });
    expect(result.status).toBe(0);
    expect(result.output).toBe(`database_url=${url}\n`);
  });
  it('selects a whole fallback URI rather than mixing roles and passwords', () => {
    const fallback = url.replace('branch-role', 'other-role');
    expect(
      resolveUrl(url.replace('fixture%40password', '***'), fallback).output
    ).toBe(`database_url=${fallback}\n`);
  });
  it.each([
    '',
    'bad-url',
    url.replace('postgresql:', 'https:'),
    url.replace('fixture%40password', '%2A%2A%2A'),
    url.replace('branch-role:fixture%40password', 'branch-role'),
    `${url}\ninjected=value`,
    `${url}&host=ep-main.neon.tech`,
    `${url}&sslmode=disable`,
  ])(
    'rejects unusable credentials or a target override without echoing the URI',
    candidate => {
      const result = resolveUrl(candidate);
      expect(result.status).toBe(1);
      expect(result.output).toBe('');
      expect(result.log).toContain('No complete ephemeral Neon connection');
      expect(result.log).not.toContain('fixture%40password');
    }
  );
  it('selects Neon for onboarding-only launch changes and makes consumers require the artifact', () => {
    const workflow = load(read('.github/workflows/ci.yml')) as {
      jobs: Record<
        string,
        {
          if: string;
          needs: string[];
          steps: { name?: string; if?: string; env?: Record<string, string> }[];
        }
      >;
    };
    expect(workflow.jobs['neon-db'].if).toContain("run_golden_path == 'true'");
    for (const name of ['onboarding', 'admin', 'chat']) {
      const job = workflow.jobs[`ci-lighthouse-${name}-pr`];
      expect(
        job.steps.find(
          step => step.name === 'Download Neon DB connection artifact'
        )?.if
      ).toBeUndefined();
      const probe = read(`.github/scripts/ci/run-${name}-lighthouse.sh`);
      expect(probe).not.toContain('CLERK');
      expect(probe).toContain('E2E_USE_TEST_AUTH_BYPASS=1');
    }
    expect(workflow.jobs['ci-pr-vercel-preview'].needs).toContain('neon-db');
  });
  it.each([
    'valid',
    'protected',
    'default',
    'wrong-host-branch',
    'unknown',
    'missing-flags',
    'malformed-endpoints',
    'unreadable',
  ] as const)(
    'checks live branch and endpoint metadata before claim-test writes: %s',
    async scenario => {
      const branch = {
        id: 'br-fixture',
        name: 'claim-dogfood-123-1',
        default: scenario === 'default',
        protected: scenario === 'protected',
      };
      const request = async (path: string) => {
        if (scenario === 'unreadable') throw new Error('fixture unavailable');
        if (path.includes('/endpoints'))
          return {
            endpoints:
              scenario === 'malformed-endpoints'
                ? (null as unknown as []) // Deliberately malformed API response.
                : [
                    {
                      branch_id:
                        scenario === 'wrong-host-branch'
                          ? 'br-main'
                          : branch.id,
                      host: 'ep-fixture.us-east-2.aws.neon.tech',
                    },
                  ],
          };
        return {
          branches:
            scenario === 'unknown'
              ? []
              : [
                  {
                    ...branch,
                    ...(scenario === 'missing-flags'
                      ? { default: undefined }
                      : {}),
                  },
                ],
        };
      };
      const result = await getIsolatedBranchTarget({
        branchId: branch.id,
        branchName: branch.name,
        neonApiKey: 'fixture-api-key',
        neonProjectId: 'fixture-project',
        request,
      });
      if (scenario === 'valid')
        expect(result).toEqual({
          branchId: branch.id,
          branchName: branch.name,
          hosts: ['ep-fixture.us-east-2.aws.neon.tech'],
        });
      else expect(result).toBeNull();
    }
  );
});

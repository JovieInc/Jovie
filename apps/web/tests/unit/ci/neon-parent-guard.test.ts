import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  attestationLines,
  evaluateCiParent,
  verifyChildLineage,
} from '../../../../../scripts/ci/neon-parent-guard.mjs';

const repoRoot = resolve(import.meta.dirname, '../../../../..');
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8');

const parent = (name: string, extra: Record<string, unknown> = {}) => ({
  id: 'br-parent-1',
  name,
  default: false,
  protected: false,
  ...extra,
});

describe('Neon CI parent guard', () => {
  it('accepts only a named synthetic non-default parent', () => {
    expect(evaluateCiParent(parent('synthetic-schema-only')).ok).toBe(true);
    expect(evaluateCiParent({ branch: parent('synthetic-ci-v1') }).ok).toBe(
      true
    );
  });

  it('refuses production, default, reserved, unnamed and unreadable parents', () => {
    for (const record of [
      parent('production'),
      parent('main'),
      parent('development'),
      parent('synthetic-x', { default: true }),
      parent('synthetic-x', { default: undefined }),
      parent('Synthetic-x'),
      { id: 'br-1', name: '' },
      null,
      undefined,
      'nope',
    ]) {
      expect(evaluateCiParent(record).ok).toBe(false);
    }
  });

  it('verifies the created branch descends from the vetted parent', () => {
    expect(
      verifyChildLineage({ branch: { parent_id: 'br-a' } }, 'br-a').ok
    ).toBe(true);
    expect(
      verifyChildLineage({ branch: { parent_id: 'br-b' } }, 'br-a').ok
    ).toBe(false);
    expect(verifyChildLineage({ branch: {} }, 'br-a').ok).toBe(false);
    expect(verifyChildLineage({ branch: { parent_id: 'br-a' } }, '').ok).toBe(
      false
    );
  });

  it('attests parent id and name', () => {
    const text = attestationLines({
      parent: parent('synthetic-ci'),
      childName: 'ci-neon-run-1',
      childId: 'br-child',
    }).join('\n');
    expect(text).toContain('synthetic-ci (br-parent-1)');
    expect(text).toContain('ci-neon-run-1 (br-child)');
  });
});

describe('Neon branch creation contract', () => {
  const script = read(
    '.github/actions/neon-create-branch-with-retry/create-branch.sh'
  );

  it('fails closed without an explicit parent and never defaults to production', () => {
    expect(script).toContain(': "${PARENT_BRANCH:?');
    expect(script).not.toMatch(/if \[ -n "\$\{PARENT_BRANCH:-\}" \]/);
    expect(script).toContain('neon-parent-guard.mjs');
    expect(script).toContain('check-parent');
    expect(script).toContain('verify-lineage');
    expect(script).toContain('GITHUB_STEP_SUMMARY');
  });

  it('wires the synthetic parent from the repository variable, not from callers', () => {
    const action = read(
      '.github/actions/neon-create-branch-with-retry/action.yml'
    );
    expect(action).toContain(
      'NEON_CI_PARENT_BRANCH: ${{ vars.NEON_CI_PARENT_BRANCH }}'
    );
    expect(action).toMatch(/parent_branch:[\s\S]*?required: false/);
    // Every caller goes through the action, so none of them names a parent.
    const workflows = readdirSync(resolve(repoRoot, '.github/workflows'))
      .filter(f => f.endsWith('.yml'))
      .map(f => read(`.github/workflows/${f}`));
    let callers = 0;
    for (const text of workflows) {
      for (const part of text
        .split('uses: ./.github/actions/neon-create-branch-with-retry')
        .slice(1)) {
        callers += 1;
        expect(part.slice(0, 200)).not.toContain('parent_branch:');
      }
    }
    expect(callers).toBeGreaterThanOrEqual(9);
  });

  it('refuses to run without a parent when the variable is unset', () => {
    const script = read(
      '.github/actions/neon-create-branch-with-retry/create-branch.sh'
    );
    expect(script).toContain('${NEON_CI_PARENT_BRANCH:-}');
    expect(script).toContain(': "${PARENT_BRANCH:?');
  });
});

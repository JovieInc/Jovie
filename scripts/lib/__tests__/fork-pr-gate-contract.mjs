import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { expect, it } from 'vitest';

const workflow = /** @type {{jobs: Record<string, {
 * steps: Array<{name?: string, run?: string, env?: Record<string, string>,
 * with?: Record<string, string>}>
 * }>}} */ (
  load(
    readFileSync(
      new URL('../../../.github/workflows/fork-pr-gate.yml', import.meta.url),
      'utf8'
    )
  )
);
const steps = workflow.jobs['fork-gate'].steps;

export function registerForkPrGateSecurityTests() {
  it('keeps fork-controlled filenames in environment data', () => {
    const discovery = steps.find(
      step => step.name === 'Check sensitive files (fork PRs only)'
    );
    const comment = steps.find(
      step => step.name === 'Comment on sensitive file changes'
    );

    expect(discovery?.run).not.toContain('echo -e');
    expect(discovery?.run).toContain(
      'SENSITIVE_FILES=$(printf \'%s\' "$SENSITIVE_FOUND"'
    );
    expect(comment?.env?.SENSITIVE_FILES).toBe(
      '$' + '{{ steps.sensitive-check.outputs.sensitive_files }}'
    );
    expect(comment?.run).not.toContain(
      '$' + '{{ steps.sensitive-check.outputs.sensitive_files }}'
    );
    expect(comment?.run).toContain('printf \'%s\\n\' "$SENSITIVE_FILES"');
    expect(comment?.run).toContain('--body-file "$BODY_FILE"');
  });

  it('limits the Dependabot gate token to writing commit statuses', () => {
    const token = workflow.jobs['dependabot-gate'].steps.find(
      step => step.name === 'Generate Jovie Bot token'
    );
    const permissions = Object.entries(token?.with ?? {}).filter(([key]) =>
      key.startsWith('permission-')
    );
    expect(Object.fromEntries(permissions)).toEqual({
      'permission-statuses': 'write',
    });
  });

  it('limits the fork gate token to required metadata access', () => {
    const token = steps.find(step => step.name === 'Generate Jovie Bot token');
    expect(token?.with).toMatchObject({
      'permission-pull-requests': 'write',
      'permission-statuses': 'write',
    });
    expect(token?.with).not.toHaveProperty('permission-issues');
    expect(token?.with).not.toHaveProperty('permission-contents');
  });
}

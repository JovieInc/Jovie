import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import {
  loadSpec,
  planActions,
  policyArgs,
  policyClaims,
  UNTRUSTED_EVENTS,
  validateSpec,
} from '../../../.github/scripts/vercel-oidc-policies.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const spec = loadSpec();
const workflowsDir = `${root}.github/workflows`;
/** @param {string} file @returns {Record<string, any>} */
const readYaml = file =>
  /** @type {Record<string, any>} */ (load(readFileSync(file, 'utf8')));
/** @param {string} file */
const triggers = file => {
  const on = readYaml(`${root}${file}`).on;
  return typeof on === 'string'
    ? [on]
    : Array.isArray(on)
      ? on
      : Object.keys(on ?? {});
};

describe('vercel OIDC policy spec (JOV-17683)', () => {
  it('validates', () => {
    expect(validateSpec(spec)).toEqual([]);
  });

  it('pins every policy to main, its own workflow file and trusted events', () => {
    for (const policy of spec.policies) {
      const claims = policyClaims(spec, policy);
      const values = name =>
        claims.filter(([k]) => k === name).map(([, v]) => v);
      expect(values('aud')).toEqual(['https://github.com/JovieInc']);
      expect(values('repository')).toEqual(['JovieInc/Jovie']);
      expect(values('ref')).toEqual(['refs/heads/main']);
      expect(values('job_workflow_ref')).toEqual([
        `JovieInc/Jovie/${policy.workflow}@refs/heads/main`,
      ]);
      expect(values('event_name').length).toBeGreaterThan(0);
      for (const event of values('event_name'))
        expect(UNTRUSTED_EVENTS.has(event)).toBe(false);
    }
  });

  it('names consumer workflows that exist and can run on a trusted event', () => {
    for (const policy of spec.policies) {
      expect(existsSync(`${root}${policy.workflow}`)).toBe(true);
      const on = triggers(policy.workflow);
      const reusable = on.includes('workflow_call');
      expect(reusable || policy.events.some(event => on.includes(event))).toBe(
        true
      );
    }
  });

  it('gives every Vercel OIDC consumer exactly one policy', () => {
    const covered = new Set(spec.policies.map(p => p.workflow));
    const consumers = readdirSync(workflowsDir)
      .filter(f => /\.ya?ml$/.test(f))
      .filter(f =>
        readFileSync(`${workflowsDir}/${f}`, 'utf8').match(
          /uses:\s*vercel\/authenticate-cli-action@|api\.vercel\.com\/login\/oauth\/token/
        )
      )
      .map(f => `.github/workflows/${f}`);
    expect(consumers.filter(f => !covered.has(f))).toEqual([]);
  });

  it('keeps migrated consumers off the stored Vercel token', () => {
    for (const policy of spec.policies) {
      const source = readFileSync(`${root}${policy.workflow}`, 'utf8');
      expect(source, policy.workflow).not.toMatch(/secrets\.VERCEL_TOKEN\b/);
      const secrets = readYaml(`${root}${policy.workflow}`).on?.workflow_call
        ?.secrets;
      expect(Object.keys(secrets ?? {}), policy.workflow).not.toContain(
        'VERCEL_TOKEN'
      );
    }
  });

  it('rejects untrusted refs, events and ambiguous policies', () => {
    const base = structuredClone(spec);
    const bad = {
      ...base,
      trustedRefs: ['refs/heads/main', 'refs/heads/gh-readonly-queue/main'],
      policies: [
        { ...base.policies[0], events: ['merge_group'] },
        {
          ...base.policies[0],
          name: 'jovie-gha-dup',
          events: ['pull_request_target'],
        },
      ],
    };
    const errors = validateSpec(bad).join('\n');
    expect(errors).toMatch(/trustedRefs must be exactly refs\/heads\/main/);
    expect(errors).toMatch(/merge_group runs untrusted code/);
    expect(errors).toMatch(/pull_request_target runs untrusted code/);
    expect(errors).toMatch(/second policy for one workflow/);
  });

  it('builds create args and plans create vs update by name', () => {
    const [first, second] = spec.policies;
    const args = policyArgs(spec, first, 'prj_x');
    expect(args).toContain('--project');
    expect(args).toContain('prj_x');
    expect(args).toContain('ref=refs/heads/main');
    expect(args.filter(a => a === '--command')).toHaveLength(
      first.commands.length
    );
    const plan = planActions(spec, [{ id: 'pol_1', name: first.name }]);
    expect(plan[0]).toMatchObject({
      action: 'update',
      id: 'pol_1',
      name: first.name,
    });
    expect(plan[1]).toMatchObject({ action: 'create', name: second.name });
  });

  it('runs the bootstrap only on main by dispatch with plan as default', () => {
    const wf = readYaml(`${workflowsDir}/vercel-oidc-policies.yml`);
    const on = wf.on;
    expect(Object.keys(on)).toEqual(['workflow_dispatch']);
    expect(on.workflow_dispatch.inputs.mode.default).toBe('plan');
    expect(wf.jobs.converge.if).toContain("github.ref == 'refs/heads/main'");
    expect(wf.permissions).toEqual({});
  });
});

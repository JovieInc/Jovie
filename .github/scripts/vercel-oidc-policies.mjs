#!/usr/bin/env node
// JOV-17683: converge Vercel CLI OIDC policies from .github/vercel-oidc-policies.json.
//   node .github/scripts/vercel-oidc-policies.mjs plan|apply
// plan lists what apply would create or update; apply runs vercel oidc-policies
// create/update with the team-member VERCEL_TOKEN from the environment. Output
// carries policy names, ids and outcomes only, never a token.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SPEC_PATH = fileURLToPath(
  new URL('../vercel-oidc-policies.json', import.meta.url)
);
export const UNTRUSTED_EVENTS = new Set([
  'pull_request',
  'pull_request_target',
  'pull_request_review',
  'pull_request_review_comment',
  'merge_group',
  'issue_comment',
  'discussion_comment',
]);
const VERCEL_CLI = 'vercel@69.5.1';

export function loadSpec(path = SPEC_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function validateSpec(spec) {
  const errors = [];
  if (spec.issuer !== 'https://token.actions.githubusercontent.com')
    errors.push('issuer must be the GitHub Actions OIDC issuer');
  if (!/^https:\/\/github\.com\/[^/]+$/.test(spec.audience ?? ''))
    errors.push('audience must be the repository owner URL');
  if (!/^[^/]+\/[^/]+$/.test(spec.repository ?? ''))
    errors.push('repository must be owner/name');
  const refs = spec.trustedRefs ?? [];
  if (refs.length === 0 || refs.some(ref => ref !== 'refs/heads/main'))
    errors.push('trustedRefs must be exactly refs/heads/main');
  const names = new Set();
  const workflows = new Set();
  for (const policy of spec.policies ?? []) {
    const label = policy.name || '(unnamed)';
    if (!/^jovie-gha-[a-z0-9-]+$/.test(policy.name ?? ''))
      errors.push(`${label}: name must match jovie-gha-<consumer>`);
    if (names.has(policy.name)) errors.push(`${label}: duplicate name`);
    names.add(policy.name);
    if (!/^\.github\/workflows\/[\w.-]+\.ya?ml$/.test(policy.workflow ?? ''))
      errors.push(`${label}: workflow must be a .github/workflows file`);
    if (workflows.has(policy.workflow))
      errors.push(
        `${label}: a second policy for one workflow makes the exchange ambiguous`
      );
    workflows.add(policy.workflow);
    if (!policy.events?.length) errors.push(`${label}: events required`);
    for (const event of policy.events ?? [])
      if (UNTRUSTED_EVENTS.has(event))
        errors.push(
          `${label}: ${event} runs untrusted code and gets no policy`
        );
    if (!policy.commands?.length) errors.push(`${label}: commands required`);
  }
  return errors;
}

export function policyClaims(spec, policy) {
  return [
    ['aud', spec.audience],
    ['repository', spec.repository],
    ...spec.trustedRefs.map(ref => ['ref', ref]),
    ...spec.trustedRefs.map(ref => [
      'job_workflow_ref',
      `${spec.repository}/${policy.workflow}@${ref}`,
    ]),
    ...policy.events.map(event => ['event_name', event]),
  ];
}

export function policyArgs(spec, policy, projectId) {
  return [
    '--name',
    policy.name,
    '--issuer',
    spec.issuer,
    ...policyClaims(spec, policy).flatMap(([k, v]) => ['--claim', `${k}=${v}`]),
    ...policy.commands.flatMap(command => ['--command', command]),
    '--project',
    projectId,
  ];
}

export function planActions(spec, existing) {
  const byName = new Map(existing.map(p => [p.name, p]));
  return spec.policies.map(policy => {
    const current = byName.get(policy.name);
    return current
      ? { action: 'update', name: policy.name, id: current.id, policy }
      : { action: 'create', name: policy.name, policy };
  });
}

function vercel(args, env) {
  return execFileSync('npx', ['--yes', VERCEL_CLI, ...args], {
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function main(mode, env = process.env) {
  if (!['plan', 'apply'].includes(mode)) throw new Error('usage: plan|apply');
  for (const name of ['VERCEL_TOKEN', 'VERCEL_ORG_ID', 'VERCEL_PROJECT_ID'])
    if (!env[name]) throw new Error(`${name} is not available to this job`);
  const spec = loadSpec();
  const errors = validateSpec(spec);
  if (errors.length) throw new Error(errors.join('\n'));
  const scope = ['--scope', env.VERCEL_ORG_ID];
  const listed = JSON.parse(
    vercel(
      ['oidc-policies', 'list', '--app', 'vercel-cli', '--json', ...scope],
      env
    )
  );
  const existing = (listed.oidcPolicies ?? []).map(p => ({
    id: p.id,
    name: p.name,
  }));
  const rows = [];
  for (const step of planActions(spec, existing)) {
    if (mode === 'plan') {
      rows.push({
        name: step.name,
        id: step.id ?? '',
        outcome: `would ${step.action}`,
      });
      continue;
    }
    const args = policyArgs(spec, step.policy, env.VERCEL_PROJECT_ID);
    const cli =
      step.action === 'create'
        ? ['oidc-policies', 'create', ...args, '--json', ...scope]
        : ['oidc-policies', 'update', step.id, ...args, '--json', ...scope];
    try {
      const out = JSON.parse(vercel(cli, env));
      const id =
        out.id ?? out.oidcPolicy?.id ?? out.policy?.id ?? step.id ?? '';
      rows.push({ name: step.name, id, outcome: `${step.action}d` });
    } catch (error) {
      const reason = String(error.stderr ?? error.message)
        .split('\n')
        .filter(Boolean)
        .slice(-3)
        .join(' ')
        .replaceAll(env.VERCEL_TOKEN, '[redacted]');
      rows.push({
        name: step.name,
        id: step.id ?? '',
        outcome: `${step.action} failed: ${reason}`,
      });
    }
  }
  const unmanaged = existing.filter(
    p => !spec.policies.some(s => s.name === p.name)
  );
  return { rows, unmanaged };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { rows, unmanaged } = main(process.argv[2]);
  const lines = [
    `### Vercel OIDC policies (${process.argv[2]})`,
    '',
    '| Policy | ID | Outcome |',
    '| --- | --- | --- |',
    ...rows.map(r => `| ${r.name} | ${r.id} | ${r.outcome} |`),
    '',
    `Unmanaged vercel-cli policies on the team: ${unmanaged.map(p => p.name || p.id).join(', ') || 'none'}`,
  ];
  console.log(lines.join('\n'));
  if (rows.some(r => r.outcome.includes('failed'))) process.exit(1);
}

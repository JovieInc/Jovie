/**
 * Domain-owner registry: domain → owner agent and model.
 * Roles must exist in canon/ownership.json.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const DOMAIN_OWNER_SCHEMA = 'jovie-domain-owner-registry/v1';

/**
 * @param {string} [root]
 */
export function loadDomainOwners(root = process.cwd()) {
  return JSON.parse(
    readFileSync(resolve(root, 'canon/domain-owners.json'), 'utf8')
  );
}

/**
 * @param {string} [root]
 */
export function loadOwnershipRoles(root = process.cwd()) {
  const ownership = JSON.parse(
    readFileSync(resolve(root, 'canon/ownership.json'), 'utf8')
  );
  return ownership.roles ?? {};
}

/**
 * @param {unknown} registry
 * @param {Record<string, { kind?: string }>} roles
 * @returns {string[]}
 */
export function validateDomainOwners(registry, roles) {
  const problems = [];
  if (!registry || typeof registry !== 'object') {
    return ['canon/domain-owners.json: registry is missing'];
  }
  const value = /** @type {Record<string, unknown>} */ (registry);
  if (value.schema !== DOMAIN_OWNER_SCHEMA) {
    problems.push(
      `canon/domain-owners.json: schema must be ${DOMAIN_OWNER_SCHEMA}`
    );
  }
  const domains = value.domains;
  if (!domains || typeof domains !== 'object') {
    problems.push('canon/domain-owners.json: domains map is required');
    return problems;
  }
  for (const [domain, entry] of Object.entries(
    /** @type {Record<string, { owner?: string, model?: string | null }>} */ (
      domains
    )
  )) {
    if (!entry?.owner) {
      problems.push(`domain ${domain}: owner is required`);
      continue;
    }
    const role = roles[entry.owner];
    if (!role) {
      problems.push(
        `domain ${domain}: owner "${entry.owner}" is not a canon/ownership.json role`
      );
      continue;
    }
    if (role.kind === 'human' && entry.owner !== 'tim') {
      problems.push(`domain ${domain}: human owners are last resort only`);
    }
    if (role.kind !== 'human' && (entry.model == null || entry.model === '')) {
      problems.push(`domain ${domain}: agent owner needs a model`);
    }
  }
  const frontier = /** @type {{
   *   status?: string,
   *   provider?: string,
   *   mode?: string,
   *   primaryFamily?: string,
   *   subscription?: string,
   *   forbidden?: string[],
   * }} */ (value.frontier ?? {});
  if (frontier.status !== 'frozen' && frontier.status !== 'live') {
    problems.push(
      'canon/domain-owners.json: frontier.status must be frozen or live'
    );
  }
  if (frontier.status === 'live') {
    if (frontier.provider !== 'capy') {
      problems.push(
        'canon/domain-owners.json: live frontier.provider must be capy'
      );
    }
    if (frontier.mode !== 'answer-only') {
      problems.push(
        'canon/domain-owners.json: live frontier.mode must be answer-only'
      );
    }
    if (!frontier.primaryFamily) {
      problems.push(
        'canon/domain-owners.json: live frontier.primaryFamily is required'
      );
    }
    if (frontier.subscription !== 'chatgpt') {
      problems.push(
        'canon/domain-owners.json: live frontier.subscription must be chatgpt'
      );
    }
    if (!frontier.forbidden?.includes('chatgpt-codex-connector')) {
      problems.push(
        'canon/domain-owners.json: live frontier must forbid chatgpt-codex-connector'
      );
    }
  }
  return problems;
}

/**
 * @param {ReturnType<typeof loadDomainOwners>} registry
 * @param {string} domain
 */
export function ownerForDomain(registry, domain) {
  const key = String(domain ?? '')
    .trim()
    .toLowerCase();
  const entry = registry.domains?.[key];
  if (!entry) return null;
  return { domain: key, ...entry };
}

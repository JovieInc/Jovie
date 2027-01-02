/**
 * Domain-expert sign-off registry, routing, and evidence (Boardy + YC Agent).
 *
 * User-prepared artifacts route to registered experts per domain. Verdicts append
 * to canon/domain-expert-signoff-evidence.jsonl. Outbound-sensitive domains still
 * require Ovie approval before any third-party send.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const REGISTRY_SCHEMA = 'jovie-domain-expert-signoff-registry/v1';
export const REGISTRY_PATH = 'canon/domain-expert-signoff-registry.json';

export const REQUEST_SCHEMA = 'jovie.domain-expert-signoff-request/v1';
export const RESPONSE_SCHEMA = 'jovie.domain-expert-signoff-response/v1';

export const EVIDENCE_SCHEMA = 'jovie-domain-expert-signoff-evidence/v1';
export const EVIDENCE_PATH = 'canon/domain-expert-signoff-evidence.jsonl';

export const VERDICTS = Object.freeze(['pass', 'fail', 'needs_changes']);
export const EXPERT_IDS = Object.freeze(['boardy', 'yc-agent']);

const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHA256_RE = /^[a-f0-9]{64}$/;
const nonEmpty = v => typeof v === 'string' && v.trim().length > 0;

/** @param {string} repoRoot */
export function loadRegistry(repoRoot) {
  const raw = JSON.parse(readFileSync(join(repoRoot, REGISTRY_PATH), 'utf8'));
  return raw;
}

/** @param {string} repoRoot */
export function loadEvidence(repoRoot) {
  const lines = readFileSync(join(repoRoot, EVIDENCE_PATH), 'utf8')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    return { header: null, entries: [] };
  }
  const header = JSON.parse(lines[0]);
  const entries = lines.slice(1).map((line, i) => {
    try {
      return JSON.parse(line);
    } catch {
      throw new Error(
        `domain-expert-signoff evidence line ${i + 2}: invalid JSON`
      );
    }
  });
  return { header, entries };
}

/**
 * @param {unknown} registry
 * @param {string} [at]
 */
export function validateRegistry(registry, at = 'registry') {
  const errors = [];
  if (!registry || typeof registry !== 'object') {
    return [`${at}: must be an object`];
  }
  /** @type {{ schema?: string, domains?: Array<{ id?: string, experts?: string[], requiresAllExperts?: boolean, outboundSensitive?: boolean }>, experts?: Record<string, unknown> }} */
  const reg = registry;
  if (reg.schema !== REGISTRY_SCHEMA) {
    errors.push(`${at}: schema must be ${REGISTRY_SCHEMA}`);
  }
  const domains = reg.domains;
  const experts = reg.experts;
  if (!Array.isArray(domains) || domains.length === 0) {
    errors.push(`${at}: domains must be a non-empty array`);
  }
  if (!experts || typeof experts !== 'object') {
    errors.push(`${at}: experts must be an object`);
  }
  const domainIds = new Set();
  for (const domain of domains ?? []) {
    const label = domain?.id ?? '?';
    if (!ID_RE.test(domain?.id ?? '')) {
      errors.push(`${at}: domain ${label}: id must be kebab-case`);
    }
    if (domainIds.has(domain.id)) {
      errors.push(`${at}: duplicate domain id ${domain.id}`);
    }
    domainIds.add(domain.id);
    if (!Array.isArray(domain.experts) || domain.experts.length === 0) {
      errors.push(`${at}: domain ${label}: experts required`);
    }
    for (const expertId of domain.experts ?? []) {
      if (!experts?.[expertId]) {
        errors.push(`${at}: domain ${label}: unknown expert ${expertId}`);
      }
    }
    if (domain.requiresAllExperts !== true) {
      errors.push(`${at}: domain ${label}: requiresAllExperts must be true`);
    }
  }
  for (const expertId of Object.keys(experts ?? {})) {
    if (!EXPERT_IDS.includes(expertId)) {
      errors.push(`${at}: expert ${expertId}: not in known expert set`);
    }
  }
  return errors;
}

/**
 * @param {ReturnType<typeof loadRegistry>} registry
 * @param {string} domainId
 */
export function routeExpertsForDomain(registry, domainId) {
  const domain = registry.domains.find(d => d.id === domainId);
  if (!domain) {
    throw new Error(`Unknown sign-off domain: ${domainId}`);
  }
  return Object.freeze([...domain.experts]);
}

/**
 * @param {unknown} request
 * @param {string} [at]
 */
export function validateSignOffRequest(request, at = 'request') {
  const errors = [];
  if (!request || typeof request !== 'object') {
    return [`${at}: must be an object`];
  }
  /** @type {{ schema?: string, domainId?: string, artifactKind?: string, artifactSha256?: string, summary?: string, outboundIntent?: boolean, ovieApprovalRequired?: boolean }} */
  const req = request;
  if (req.schema !== REQUEST_SCHEMA) {
    errors.push(`${at}: schema must be ${REQUEST_SCHEMA}`);
  }
  if (!ID_RE.test(req.domainId ?? '')) {
    errors.push(`${at}: domainId required`);
  }
  if (!nonEmpty(req.artifactKind)) {
    errors.push(`${at}: artifactKind required`);
  }
  if (!SHA256_RE.test(req.artifactSha256 ?? '')) {
    errors.push(`${at}: artifactSha256 must be sha256 hex`);
  }
  if (!nonEmpty(req.summary)) {
    errors.push(`${at}: summary required`);
  } else if (req.summary.length > 2000) {
    errors.push(`${at}: summary max 2000 chars`);
  }
  if (req.outboundIntent === true && req.ovieApprovalRequired !== true) {
    errors.push(
      `${at}: outboundIntent requires ovieApprovalRequired: true (Ovie gate)`
    );
  }
  return errors;
}

/**
 * @param {unknown} response
 * @param {string} [at]
 */
export function validateSignOffResponse(response, at = 'response') {
  const errors = [];
  if (!response || typeof response !== 'object') {
    return [`${at}: must be an object`];
  }
  /** @type {{ schema?: string, expertId?: string, verdict?: string, rationale?: string, at?: string, source?: string }} */
  const res = response;
  if (res.schema !== RESPONSE_SCHEMA) {
    errors.push(`${at}: schema must be ${RESPONSE_SCHEMA}`);
  }
  if (!EXPERT_IDS.includes(res.expertId)) {
    errors.push(`${at}: expertId must be boardy|yc-agent`);
  }
  if (!VERDICTS.includes(res.verdict)) {
    errors.push(`${at}: verdict must be pass|fail|needs_changes`);
  }
  if (!nonEmpty(res.rationale)) {
    errors.push(`${at}: rationale required`);
  }
  if (!nonEmpty(res.at)) {
    errors.push(`${at}: at required`);
  }
  if (!nonEmpty(res.source)) {
    errors.push(`${at}: source required`);
  }
  return errors;
}

/**
 * @param {unknown} row
 * @param {ReturnType<typeof loadRegistry>} registry
 * @param {string} [at]
 */
export function validateEvidenceRow(row, registry, at = 'evidence') {
  const errors = [];
  if (!row || typeof row !== 'object') {
    return [`${at}: must be an object`];
  }
  /** @type {{ domainId?: string, artifactSha256?: string, expertId?: string, verdict?: string, rationale?: string, at?: string, source?: string }} */
  const ev = row;
  const domain = registry.domains.find(d => d.id === ev.domainId);
  if (!ID_RE.test(ev.domainId ?? '')) {
    errors.push(`${at}: domainId required`);
  } else if (!domain) {
    errors.push(`${at}: unknown domainId ${ev.domainId}`);
  }
  if (!SHA256_RE.test(ev.artifactSha256 ?? '')) {
    errors.push(`${at}: artifactSha256 required`);
  }
  if (!EXPERT_IDS.includes(ev.expertId)) {
    errors.push(`${at}: expertId invalid`);
  } else if (domain && !domain.experts.includes(ev.expertId)) {
    errors.push(`${at}: expert not assigned to domain`);
  }
  if (!VERDICTS.includes(ev.verdict)) {
    errors.push(`${at}: verdict invalid`);
  }
  if (!nonEmpty(ev.rationale)) {
    errors.push(`${at}: rationale required`);
  }
  if (!nonEmpty(ev.at)) {
    errors.push(`${at}: at required`);
  }
  if (!nonEmpty(ev.source)) {
    errors.push(`${at}: source required`);
  }
  return errors;
}

/**
 * @param {string} domainId
 * @param {ReturnType<typeof loadRegistry>} registry
 */
export function domainRequiresOvieForOutbound(registry, domainId) {
  const domain = registry.domains.find(d => d.id === domainId);
  return domain?.outboundSensitive === true;
}

/**
 * @param {{
 *   domainId: string,
 *   artifactSha256: string,
 *   registry: ReturnType<typeof loadRegistry>,
 *   evidenceEntries: unknown[],
 * }} input
 */
export function evaluateSignOffReadiness({
  domainId,
  artifactSha256,
  registry,
  evidenceEntries,
}) {
  const experts = routeExpertsForDomain(registry, domainId);
  const domain = registry.domains.find(d => d.id === domainId);
  const passes = new Set();
  const blockers = [];

  for (const row of evidenceEntries) {
    if (!row || typeof row !== 'object') continue;
    /** @type {{ domainId?: string, artifactSha256?: string, expertId?: string, verdict?: string, rationale?: string }} */
    const ev = row;
    if (ev.domainId !== domainId || ev.artifactSha256 !== artifactSha256) {
      continue;
    }
    const errors = validateEvidenceRow(row, registry);
    if (errors.length > 0) {
      blockers.push(...errors);
    } else if (ev.verdict === 'pass') {
      passes.add(ev.expertId);
    } else if (ev.verdict === 'fail') {
      blockers.push(`${ev.expertId}: fail — ${ev.rationale}`);
    } else if (ev.verdict === 'needs_changes') {
      blockers.push(`${ev.expertId}: needs_changes — ${ev.rationale}`);
    }
  }

  for (const expertId of experts) {
    if (!passes.has(expertId)) {
      blockers.push(`missing pass from ${expertId}`);
    }
  }

  const ready = blockers.length === 0 && experts.every(id => passes.has(id));
  return {
    ready,
    domainId,
    artifactSha256,
    experts,
    outboundSensitive: domain?.outboundSensitive === true,
    ovieApprovalStillRequired: domain?.outboundSensitive === true,
    blockers,
  };
}

/** Deterministic artifact hash for tests and pinning. */
export function hashArtifactBody(body) {
  return createHash('sha256').update(String(body), 'utf8').digest('hex');
}

/** @param {string} repoRoot */
export function assertRegistryOnDisk(repoRoot) {
  const path = join(repoRoot, REGISTRY_PATH);
  if (!existsSync(path)) {
    throw new Error(`Missing ${REGISTRY_PATH}`);
  }
}

#!/usr/bin/env node
/**
 * Post-merge main scan: file/close Linear remediation issues per serviceId.
 */
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  attachEvidenceToOpenIssue,
  closeLinearIssueByFingerprint,
  remediationTriggersEnabled,
  upsertLinearIssueByTitleFingerprint,
} from '../lib/linear-issue-intake.mjs';
import {
  listScannableFiles,
  runConnectorFirstScan,
} from './connector-first-check.mjs';
import {
  formatRoutingBlurb,
  loadServiceConnectorRegistry,
} from './service-connectors.mjs';

/** @param {import('./connector-first-check.mjs').Finding} f */
function evidenceBody(f, runUrl, evidenceMarker) {
  return `${evidenceMarker}

### Call site
- \`${f.file}:${f.line}\`
- class: \`${f.class}\`
- excerpt: \`${String(f.match).slice(0, 120)}\`
${runUrl ? `- run: ${runUrl}` : ''}`;
}

/** @param {string} serviceId */
function buildIssueDescription(serviceId, findings, runUrl, root) {
  const { services } = loadServiceConnectorRegistry(root);
  const row = services.find(s => s.id === serviceId);
  const routing = row
    ? formatRoutingBlurb(row)
    : 'Add or verify a registry row.';
  const rows = findings
    .map(
      f =>
        `| \`${f.file}:${f.line}\` | ${f.class} | \`${String(f.match).slice(0, 60)}\` |`
    )
    .join('\n');
  return `## Connector-first debt (${serviceId})

Route third-party work through the official MCP namespace or documented CLI before browser, paste-in, or agent-relay paths.

**Routing:** ${routing}

| Location | Class | Match |
| --- | --- | --- |
${rows}

## Acceptance criteria
- Remove or replace bypass prose with service-specific official-path language.
- Post-merge scan shows zero findings for \`${serviceId}\`.

${runUrl ? `Run: ${runUrl}` : ''}`;
}

/**
 * @param {{ root?: string, env?: typeof process.env, fetchImpl?: typeof fetch }} [opts]
 */
export async function runConnectorFirstMainIntake(opts = {}) {
  const root = opts.root ?? process.cwd();
  const env = opts.env ?? process.env;
  if (!remediationTriggersEnabled(env)) {
    return {
      ok: true,
      action: 'skipped',
      reason: 'remediation_triggers_disabled',
    };
  }

  const paths = listScannableFiles(root);
  const { findings } = runConnectorFirstScan(root, paths);
  const runUrl =
    env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
      ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
      : '';

  /** @type {Map<string, typeof findings>} */
  const byService = new Map();
  for (const f of findings) {
    const list = byService.get(f.service) ?? [];
    list.push(f);
    byService.set(f.service, list);
  }

  const activeIds = loadServiceConnectorRegistry(root)
    .services.filter(s => s.status === 'active')
    .map(s => s.id);

  /** @type {Record<string, unknown>[]} */
  const actions = [];
  let ok = true;

  for (const serviceId of [...activeIds, 'unverified']) {
    const fingerprint = `connector-first-${serviceId}`;
    const list = byService.get(serviceId) ?? [];

    if (list.length === 0) {
      const closed = await closeLinearIssueByFingerprint({
        fingerprint,
        labelKey: fingerprint,
        runId: env.GITHUB_RUN_ID,
        comment: 'Main scan: no connector-first findings for this service.',
        apiKey: env.LINEAR_API_KEY,
        fetchImpl: opts.fetchImpl,
      });
      actions.push({ serviceId, close: closed });
      continue;
    }

    const title = `${fingerprint} — route ${serviceId} through connector`;
    const upserted = await upsertLinearIssueByTitleFingerprint({
      fingerprint,
      labelKey: fingerprint,
      title,
      priority: 3,
      preserveOpenState: true,
      description: buildIssueDescription(serviceId, list, runUrl, root),
      apiKey: env.LINEAR_API_KEY,
      fetchImpl: opts.fetchImpl,
    });
    actions.push({ serviceId, upsert: upserted });
    if (!upserted.ok) ok = false;

    for (const f of list) {
      const marker = createHash('sha256')
        .update(`${f.file}:${f.line}:${f.class}:${f.match}`)
        .digest('hex')
        .slice(0, 16);
      const evidenceMarker = `connector-first:${marker}`;
      const attached = await attachEvidenceToOpenIssue({
        fingerprint,
        evidenceMarker,
        body: evidenceBody(f, runUrl, evidenceMarker),
        apiKey: env.LINEAR_API_KEY,
        fetchImpl: opts.fetchImpl,
      });
      if (!attached.ok) ok = false;
    }
  }

  return { ok, findingCount: findings.length, actions };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  runConnectorFirstMainIntake()
    .then(r => {
      console.log(JSON.stringify(r, null, 2));
      if (!r.ok) process.exitCode = 1;
    })
    .catch(err => {
      console.error(err);
      process.exitCode = 1;
    });
}

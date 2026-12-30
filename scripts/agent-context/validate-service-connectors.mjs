import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { RETIRED_MCP_NAMES } from './retired-mcp-guard.mjs';
import {
  loadServiceConnectorRegistry,
  REGISTRY_REL,
  SCHEMA,
} from './service-connectors.mjs';

const CATALOG_REL = 'scripts/agent-context/mcp-catalog-snapshot.json';
const STALE_WARN_DAYS = 30;
const STALE_INVESTIGATE_DAYS = 60;

/** @param {string} root */
export function loadMcpCatalogSnapshot(root = process.cwd()) {
  const path = resolve(root, CATALOG_REL);
  if (!existsSync(path)) throw new Error(`missing ${CATALOG_REL}`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * @param {string} [root]
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
export function validateServiceConnectors(root = process.cwd()) {
  const errors = [];
  const warnings = [];
  const { header, services } = loadServiceConnectorRegistry(root);
  if (!header.updatedAt) warnings.push(`${REGISTRY_REL}: missing updatedAt`);

  const catalog = loadMcpCatalogSnapshot(root);
  const namespaces = catalog.namespaces ?? {};
  const ids = new Set();

  const now = Date.parse(`${header.updatedAt ?? ''}T00:00:00Z`) || Date.now();

  for (const row of services) {
    if (!row.id) {
      errors.push('service row missing id');
      continue;
    }
    if (ids.has(row.id)) errors.push(`duplicate service id ${row.id}`);
    ids.add(row.id);

    if (!Array.isArray(row.aliases) || row.aliases.length === 0) {
      errors.push(`${row.id}: missing aliases`);
    }
    const ns = row.connector?.mcpNamespace;
    const cli = row.connector?.cli;
    if (!ns && !cli) {
      errors.push(`${row.id}: need mcpNamespace or cli`);
    }
    if (ns && RETIRED_MCP_NAMES.includes(ns.toLowerCase())) {
      errors.push(`${row.id}: retired mcpNamespace ${ns}`);
    }
    if (ns) {
      const tools = namespaces[ns];
      if (!tools) {
        errors.push(
          `${row.id}: mcpNamespace ${ns} missing from catalog snapshot`
        );
      } else if (row.pinnedTools?.length) {
        for (const tool of row.pinnedTools) {
          if (!tools.includes(tool)) {
            errors.push(
              `${row.id}: pinnedTools ${tool} not in catalog for ${ns}`
            );
          }
        }
      }
    }
    if (row.lastVerifiedAt && row.status === 'active') {
      const ageDays =
        (now - Date.parse(`${row.lastVerifiedAt}T00:00:00Z`)) /
        (24 * 60 * 60 * 1000);
      if (ageDays > STALE_INVESTIGATE_DAYS) {
        warnings.push(
          `${row.id}: lastVerifiedAt ${row.lastVerifiedAt} > ${STALE_INVESTIGATE_DAYS}d (investigate)`
        );
      } else if (ageDays > STALE_WARN_DAYS) {
        warnings.push(
          `${row.id}: lastVerifiedAt ${row.lastVerifiedAt} > ${STALE_WARN_DAYS}d`
        );
      }
    }
  }

  if (catalog.schema && catalog.schema !== 'jovie-mcp-catalog-snapshot/v1') {
    errors.push(`catalog schema mismatch: ${catalog.schema}`);
  }

  return { ok: errors.length === 0, errors, warnings, schema: SCHEMA };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const result = validateServiceConnectors();
  for (const w of result.warnings) console.warn(`::warning::${w}`);
  for (const e of result.errors) console.error(`::error::${e}`);
  process.exitCode = result.ok ? 0 : 1;
}

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const REGISTRY_REL = 'canon/agent-service-connectors.jsonl';
export const SCHEMA = 'jovie-agent-service-connectors/v1';

/** @typedef {{ id: string, status: string, displayName?: string, aliases: string[], connector: { mcpNamespace?: string | null, cli?: string | null }, pinnedTools?: string[], webHosts?: string[], notes?: string, owner?: string, lastVerifiedAt?: string, verifiedBy?: string }} ServiceRow */

/**
 * @param {string} root
 * @returns {{ header: { schema: string, updatedAt?: string }, services: ServiceRow[] }}
 */
export function loadServiceConnectorRegistry(root = process.cwd()) {
  const path = resolve(root, REGISTRY_REL);
  if (!existsSync(path)) {
    throw new Error(`missing registry ${REGISTRY_REL}`);
  }
  const lines = readFileSync(path, 'utf8').split('\n').filter(Boolean);
  const header = JSON.parse(lines[0]);
  if (header.schema !== SCHEMA) {
    throw new Error(`registry schema mismatch: ${header.schema}`);
  }
  /** @type {ServiceRow[]} */
  const services = [];
  for (const line of lines.slice(1)) {
    services.push(JSON.parse(line));
  }
  return { header, services };
}

/** @param {ServiceRow} row */
export function isActiveService(row) {
  return row.status === 'active';
}

/**
 * @param {string} text
 * @param {ServiceRow[]} services
 * @returns {{ id: string, alias: string } | null}
 */
export function matchServiceAlias(text, services) {
  const lower = text.toLowerCase();
  for (const row of services) {
    if (row.status === 'deprecated') continue;
    for (const alias of row.aliases ?? []) {
      const a = alias.toLowerCase().trim();
      if (!a) continue;
      const re = new RegExp(
        `(?<![a-z0-9])${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`,
        'i'
      );
      if (re.test(lower)) return { id: row.id, alias };
    }
    if (
      row.id &&
      new RegExp(
        `(?<![a-z0-9])${row.id.replace(/-/g, '[\\s-]')}(?![a-z0-9])`,
        'i'
      ).test(lower)
    ) {
      return { id: row.id, alias: row.id };
    }
  }
  return null;
}

/** @param {ServiceRow} row */
export function formatRoutingBlurb(row) {
  const parts = [];
  if (row.connector?.mcpNamespace) {
    parts.push(
      `MCP namespace \`${row.connector.mcpNamespace}\` (use GetDynamicTools).`
    );
  }
  if (row.connector?.cli) parts.push(`CLI: \`${row.connector.cli}\`.`);
  if (row.notes) parts.push(row.notes);
  return parts.join(' ');
}

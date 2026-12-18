#!/usr/bin/env node
/** Alerts when Jovie Bot installation 112037986 (app 2934433) nears quota. */

export const JOVIE_BOT_APP_ID = '2934433';
export const JOVIE_BOT_INSTALLATION_ID = '112037986';
export const JOVIE_BOT_INSTALLATION_ALERT_PCT = 80;

/**
 * @param {{ id: string, usedPct?: number | null, plannedPct?: number | null, remaining?: number | null, limit?: number | null }} row
 * @param {(line: string) => void} [emit]
 */
export function emitJovieBotInstallationAlert(
  row,
  emit = line => process.stderr.write(`${line}\n`)
) {
  if (row.id !== 'github-app-core' && row.id !== 'github-app-graphql')
    return false;
  const used = row.usedPct ?? null;
  const planned = row.plannedPct ?? null;
  const worst = Math.max(used ?? 0, planned ?? 0);
  if (worst < JOVIE_BOT_INSTALLATION_ALERT_PCT) return false;
  const parts = [
    `${row.id} worst headroom ${worst}%`,
    used != null ? `${used}% live used` : 'no live read',
    planned != null ? `${planned}% planned/hr` : 'no declared budget',
  ];
  if (row.remaining != null && row.limit != null) {
    parts.push(`${row.remaining}/${row.limit} remaining`);
  }
  emit(
    `::warning title=jovie-bot-installation-${JOVIE_BOT_INSTALLATION_ID}::` +
      `GitHub App ${JOVIE_BOT_APP_ID} installation ${JOVIE_BOT_INSTALLATION_ID}: ${parts.join('; ')}. ` +
      'Pause unbudgeted polling on this installation; route bulk reads to Origin where supported.'
  );
  return true;
}

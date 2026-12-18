#!/usr/bin/env node
/**
 * Rank declared and workflow consumers of Jovie Bot (installation 112037986).
 * Read-only; prints JSON to stdout.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { declaredBudgets } from './rate-limit-headroom.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');

const APP_LIMITS = new Set(['github-app-core', 'github-app-graphql']);

function workflowMints(rootDir) {
  const dir = join(rootDir, '.github/workflows');
  const rows = [];
  for (const file of readdirSync(dir).filter(name => name.endsWith('.yml'))) {
    const text = readFileSync(join(dir, file), 'utf8');
    const mints = (text.match(/create-github-app-token@/g) ?? []).length;
    const botMints =
      text.includes('JOVIE_BOT_PRIVATE_KEY') &&
      text.includes('create-github-app-token')
        ? (text.match(/create-github-app-token@[^\n]+/g) ?? []).filter(block =>
            /JOVIE_BOT_PRIVATE_KEY|JOVIE_BOT_APP_ID/.test(
              text.slice(text.indexOf(block), text.indexOf(block) + 400)
            )
          ).length
        : 0;
    if (mints)
      rows.push({
        workflow: file,
        mintSteps: mints,
        jovieBotMintSteps: botMints,
      });
  }
  return rows.sort((a, b) => b.jovieBotMintSteps - a.jovieBotMintSteps);
}

function declaredByFile(rootDir) {
  const out = [];
  for (const [limit, row] of Object.entries(declaredBudgets(rootDir))) {
    if (!APP_LIMITS.has(limit)) continue;
    for (const entry of row.declaredBy) {
      out.push({ path: entry.path, limit, perHour: entry.perHour });
    }
  }
  return out.sort((a, b) => b.perHour - a.perHour);
}

function summarizeDeclared(declared) {
  const totals = {};
  for (const row of declared) {
    totals[row.limit] = (totals[row.limit] ?? 0) + row.perHour;
  }
  return totals;
}

export function measure(rootDir = root) {
  const declared = declaredByFile(rootDir);
  const totals = summarizeDeclared(declared);
  const workflows = workflowMints(rootDir);
  const topDeclared = [];
  const byPath = new Map();
  for (const row of declared) {
    const prev = byPath.get(row.path) ?? {
      path: row.path,
      githubAppCore: 0,
      githubAppGraphql: 0,
    };
    if (row.limit === 'github-app-core') prev.githubAppCore += row.perHour;
    if (row.limit === 'github-app-graphql')
      prev.githubAppGraphql += row.perHour;
    byPath.set(row.path, prev);
  }
  for (const row of byPath.values()) {
    topDeclared.push({
      ...row,
      totalPerHour: row.githubAppCore + row.githubAppGraphql,
    });
  }
  topDeclared.sort((a, b) => b.totalPerHour - a.totalPerHour);

  return {
    schema: 'jovie-jovie-bot-quota-measurement/v1',
    installationId: '112037986',
    appId: '2934433',
    declaredPerHour: totals,
    topDeclaredFiles: topDeclared.slice(0, 25),
    workflowsByJovieBotMints: workflows
      .filter(w => w.jovieBotMintSteps > 0)
      .slice(0, 25),
    controlLoops: [
      'merge-queue-green-enroll.yml',
      'lane-fix-relay.yml',
      'main-red-eject.yml',
      'auto-ready-green-drafts (ci.yml job)',
      'source-validation.yml (Security Evidence Ops + dependency-review mints)',
    ],
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(`${JSON.stringify(measure(), null, 2)}\n`);
}

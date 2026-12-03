#!/usr/bin/env tsx
/**
 * Emit trust-surface-visual/v1 receipts from existing visual producer artifacts.
 *
 *   pnpm --filter @jovie/web exec tsx scripts/emit-trust-surface-visual.ts -- \
 *     --artifacts <route-dom-artifacts-dir> \
 *     [--marketing-critic <findings.json|jsonl>] \
 *     [--judge <judge.json>] \
 *     [--id <run-id>] \
 *     [--platform muse|grok|chatgpt|claude|all] \
 *     [--out-dir apps/web/lib/agent-distribution/receipts] \
 *     [--dry-run]
 *
 * Does not submit marketplace listings. Does not invent homepage taste approval.
 * Exit 0 when the receipt is written (or printed); exit 1 when severe findings
 * remain (gate would fail); exit 2 on usage/IO errors.
 */
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkTrustSurfaceVisual,
  PLATFORMS,
} from '@/lib/agent-distribution/readiness';
import {
  buildTrustSurfaceVisualReceipt,
  countSevereFindings,
  expandJudgeFindings,
  type JudgeFinding,
  loadMarketingCriticFindings,
  loadRouteDomCells,
  writeTrustSurfaceVisualReceipt,
} from '@/lib/agent-distribution/trust-surface-visual';

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  const value = index > 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith('--') ? value : undefined;
}

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

async function main(): Promise<number> {
  const artifacts = arg('artifacts');
  if (!artifacts) {
    console.error(
      'Usage: pnpm --filter @jovie/web exec tsx scripts/emit-trust-surface-visual.ts -- --artifacts <dir> [--platform muse|all] [--dry-run]'
    );
    return 2;
  }
  const platformArg = arg('platform') ?? 'all';
  const platforms =
    platformArg === 'all'
      ? PLATFORMS
      : PLATFORMS.filter(p => p === platformArg);
  if (!platforms.length) {
    console.error(
      `Unknown platform "${platformArg}". Expected one of: all, ${PLATFORMS.join(', ')}`
    );
    return 2;
  }

  const { headSha, cells } = await loadRouteDomCells(resolve(artifacts));
  const extras = [];
  const criticPath = arg('marketing-critic');
  if (criticPath) {
    extras.push(
      ...loadMarketingCriticFindings(
        await readFile(resolve(criticPath), 'utf8')
      )
    );
  }
  const judgePath = arg('judge');
  if (judgePath) {
    const parsed: unknown = JSON.parse(
      await readFile(resolve(judgePath), 'utf8')
    );
    const screens =
      parsed &&
      typeof parsed === 'object' &&
      'screens' in parsed &&
      parsed.screens &&
      typeof parsed.screens === 'object' &&
      !Array.isArray(parsed.screens)
        ? (parsed.screens as Record<string, readonly JudgeFinding[]>)
        : null;
    const byRoute =
      screens ??
      ((parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed
        : {}) as Record<string, readonly JudgeFinding[]>);
    extras.push(...expandJudgeFindings(byRoute));
  }

  const receipt = buildTrustSurfaceVisualReceipt({
    id: arg('id') ?? `tsv-${headSha?.slice(0, 12) ?? 'local'}-${Date.now()}`,
    sourceGitSha: headSha,
    cells,
    extras,
  });
  const gate = checkTrustSurfaceVisual(receipt);
  const severe = countSevereFindings(receipt);
  process.stdout.write(
    `${JSON.stringify(
      {
        schema: receipt.schema,
        id: receipt.id,
        sourceGitSha: receipt.sourceGitSha,
        cells: cells.length,
        extras: extras.length,
        severe,
        gate: gate.status,
        reasons: gate.reasons,
      },
      null,
      2
    )}\n`
  );

  if (flag('dry-run')) return severe > 0 ? 1 : 0;

  const outDir = resolve(
    arg('out-dir') ?? resolve(WEB, 'lib/agent-distribution/receipts')
  );
  const written = await writeTrustSurfaceVisualReceipt(
    receipt,
    outDir,
    platforms
  );
  for (const path of written) process.stderr.write(`wrote ${path}\n`);
  return severe > 0 ? 1 : 0;
}

main().then(
  code => process.exit(code),
  error => {
    console.error(String(error));
    process.exit(2);
  }
);

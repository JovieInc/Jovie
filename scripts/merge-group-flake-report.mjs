#!/usr/bin/env node
/**
 * Classify one merge-group run and print the flake share of a decided window.
 *
 *   node scripts/merge-group-flake-report.mjs classify --run-file run.json [--history history.json]
 *   node scripts/merge-group-flake-report.mjs share --success 590 --failure 183 --flakes 95
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  classifyMergeGroupFailure,
  flakeShare,
} from './lib/merge-group-flake-classify.mjs';

function flag(argv, name, fallback = null) {
  const index = argv.indexOf(name);
  if (index === -1 || index + 1 >= argv.length) return fallback;
  return argv[index + 1];
}

export function main(argv = process.argv.slice(2)) {
  const mode = argv[0];
  if (mode === 'share') {
    const report = flakeShare({
      success: Number(flag(argv, '--success', '0')),
      failure: Number(flag(argv, '--failure', '0')),
      flakeFailures: Number(flag(argv, '--flakes', '0')),
    });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return report;
  }
  if (mode === 'classify') {
    const runPath = flag(argv, '--run-file');
    const run = JSON.parse(readFileSync(runPath, 'utf8'));
    const metaPath = flag(argv, '--meta');
    const meta =
      metaPath && existsSync(metaPath)
        ? JSON.parse(readFileSync(metaPath, 'utf8'))
        : {};
    const historyPath = flag(argv, '--history');
    const ledger =
      historyPath && existsSync(historyPath)
        ? JSON.parse(readFileSync(historyPath, 'utf8'))
        : { failures: [], flips: [] };
    const history = [
      ...(ledger.failures ?? []).map(row => ({
        headSha: row.headSha,
        subject: row.subject,
        testFile: row.testFile,
        conclusion: row.conclusion ?? 'failure',
      })),
      ...(ledger.flips ?? []).map(row => ({
        headSha: row.headSha,
        subject: row.subject,
        testFile: row.testFile,
        conclusion: 'success',
        flipped: true,
      })),
      ...(Array.isArray(ledger) ? ledger : []),
    ];
    const laterAttemptConclusion =
      Number(run.runAttempt ?? 1) > 1 ? run.conclusion : null;
    const report = classifyMergeGroupFailure({
      ...run,
      attempt1Conclusion: meta.attempt1Conclusion ?? run.attempt1Conclusion,
      laterAttemptConclusion:
        run.laterAttemptConclusion ?? laterAttemptConclusion,
      history,
    });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return report;
  }
  throw new Error(
    'Usage: classify --run-file PATH | share --success N --failure N --flakes N'
  );
}

/**
 * @param {{
 *   runFile?: string,
 *   metaFile?: string,
 *   historyFile?: string,
 *   outFile?: string,
 * }} [input]
 */
export function writeClassificationReceipt({
  runFile,
  metaFile,
  historyFile,
  outFile,
} = {}) {
  const argv = ['classify', '--run-file', runFile];
  if (metaFile && existsSync(metaFile)) argv.push('--meta', metaFile);
  if (historyFile && existsSync(historyFile))
    argv.push('--history', historyFile);
  const report = main(argv);
  const text = `${JSON.stringify(report, null, 2)}\n`;
  writeFileSync(outFile ?? join(dirname(runFile), 'classification.json'), text);
  return report;
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

import { spawn } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ONBOARDING_INTAKE_CAPTURE_ROUTE } from './pr-visual-capture-onboarding.mjs';

/**
 * A bounded fixture proof on the visual lane's existing exact-head server.
 * @param {{routes: string[], baseUrl: string, outDir: string, exactHead: string}} input
 * @param {{
 *   cwd?: string,
 *   env?: NodeJS.ProcessEnv,
 *   spawnProcess?: (command: string, args: string[], options: import('node:child_process').SpawnOptions) => import('node:events').EventEmitter,
 *   readReport?: (path: string, encoding: 'utf8') => Promise<string>,
 *   removeOutput?: (path: string, options: {recursive: boolean, force: boolean}) => Promise<void>,
 *   writeReceipt?: (path: string, contents: string) => Promise<void>,
 * }} dependencies
 */
export async function runIntakeInteractionProof(
  { routes, baseUrl, outDir, exactHead },
  {
    cwd = process.cwd(),
    env = process.env,
    spawnProcess = spawn,
    readReport = readFile,
    removeOutput = rm,
    writeReceipt = writeFile,
  } = {}
) {
  if (!routes.includes(ONBOARDING_INTAKE_CAPTURE_ROUTE)) return;
  if (!/^[0-9a-f]{40}$/.test(exactHead ?? ''))
    throw new Error('Intake interaction proof requires an exact source SHA.');
  const target = new URL(baseUrl);
  if (
    target.protocol !== 'http:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)
  )
    throw new Error(
      'Intake interaction proof requires the local visual server.'
    );

  const output = resolve(cwd, 'apps/web/test-results/pr-visual-intake');
  const report = join(output, 'results.json');
  // A rerun must never certify an earlier report if the browser did not run.
  await removeOutput(output, { recursive: true, force: true });
  let result;
  try {
    const child = spawnProcess(
      process.execPath,
      [
        join(cwd, '.github/scripts/guard-playwright-artifacts.mjs'),
        '--run',
        '--',
        'pnpm',
        '--filter',
        '@jovie/web',
        'exec',
        'playwright',
        'test',
        'tests/e2e/waitlist-intake-retry.spec.ts',
        '--config=playwright.config.noauth.ts',
        '--project=chromium',
        '--workers=1',
        '--retries=0',
        `--reporter=line,${join(cwd, '.github/scripts/pr-visual-intake-reporter.mjs')}`,
        `--output=${output}`,
      ],
      {
        cwd,
        env: {
          ...env,
          CI: 'true',
          BASE_URL: baseUrl,
          E2E_SKIP_WEB_SERVER: '1',
          E2E_SKIP_SEED: '1',
          E2E_SKIP_WARMUP: '1',
          PR_VISUAL_HEAD_SHA: exactHead,
          PLAYWRIGHT_JSON_OUTPUT_FILE: report,
          PLAYWRIGHT_ARTIFACT_PATHS: output,
          // Preserve scanned error-context diagnostics; raw images stay private.
          PLAYWRIGHT_ARTIFACT_ALLOW_MARKDOWN: 'true',
          PLAYWRIGHT_ARTIFACT_ALLOW_IMAGES: 'false',
          PLAYWRIGHT_ARTIFACT_ALLOW_PUBLIC_IMAGES: 'false',
        },
        stdio: 'inherit',
      }
    );
    result = await new Promise((resolveResult, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolveResult({ code, signal }));
    });
  } catch {
    result = { code: null, signal: null };
  }

  const receipt = {
    schema: 'jovie.pr-visual-intake-interaction/v1',
    sourceSha: exactHead,
    route: ONBOARDING_INTAKE_CAPTURE_ROUTE,
    spec: 'tests/e2e/waitlist-intake-retry.spec.ts',
    presentationOnly: true,
    status: 'failed',
    code: result.code,
    signal: result.signal,
    counts: null,
  };
  if (result.code === 0 && !result.signal) {
    // Only fixed counts enter the uploaded visual artifact. The canonical
    // producer guard owns raw reports/attachments, including failure evidence.
    try {
      const { stats, suites, status, errorCount } = JSON.parse(
        await readReport(report, 'utf8')
      );
      const counts = ['expected', 'unexpected', 'flaky', 'skipped'].map(
        key => stats?.[key]
      );
      if (counts.every(value => Number.isSafeInteger(value) && value >= 0))
        receipt.counts = Object.fromEntries(
          ['passed', 'failed', 'flaky', 'skipped'].map((key, i) => [
            key,
            counts[i],
          ])
        );
      const tests = suites.flatMap(suite =>
        suite.specs.flatMap(spec => spec.tests)
      );
      if (
        counts[0] === 2 &&
        counts.slice(1).every(value => value === 0) &&
        status === 'passed' &&
        errorCount === 0 &&
        tests.length === 2 &&
        tests.every(
          test =>
            test.projectName === 'chromium' &&
            test.status === 'expected' &&
            test.results.length === 1 &&
            test.results[0].status === 'passed' &&
            test.results[0].retry === 0
        )
      )
        receipt.status = 'passed';
    } catch {
      // Missing or malformed reports cannot certify successful execution.
    }
  }
  await writeReceipt(
    join(outDir, 'intake-interaction.json'),
    JSON.stringify(receipt, null, 2)
  );
  if (receipt.status !== 'passed')
    throw new Error(
      'Intake fixture interaction proof or artifact verification failed.'
    );
  return receipt;
}

import {
  formatFindingLines,
  isScannableRelativePath,
  loadConfig as loadConnectorFirstConfig,
  runConnectorFirstScan,
} from './connector-first-check.mjs';

/**
 * @param {string} cwd
 * @param {string[]} changedPaths
 * @param {NodeJS.ProcessEnv} env
 */
export async function runPreflightConnectorFirst(cwd, changedPaths, env) {
  const scannable = changedPaths.filter(isScannableRelativePath);
  if (scannable.length === 0) {
    return { code: 0, out: 'no scannable paths in diff' };
  }
  const result = runConnectorFirstScan(cwd, scannable);
  const config = loadConnectorFirstConfig();
  const mode = (env.RUN_MODE ?? 'report').toLowerCase();
  const enforce = mode === 'enforce' && config.preflightEnforce === true;
  return {
    code: enforce && !result.ok ? 1 : 0,
    out: formatFindingLines(result.findings).join('\n') || 'ok',
  };
}

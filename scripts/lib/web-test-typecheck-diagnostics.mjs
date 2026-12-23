/** Opt-in observations; the compiler result remains the baseline gate's input. */
import { statSync } from 'node:fs';

export const WEB_TEST_BUILDINFO = 'apps/web/.cache/tsbuildinfo-tests';
export const WEB_TEST_DIAGNOSTICS_PREFIX = '[web-test-typecheck:diagnostics] ';

/**
 * Native flags for a repeatable work count (JOV-17914). The checker splits
 * files between parallel workers, each of which redoes shared types, so the
 * default count moves by about 20% when an unrelated edit reorders the files.
 * One worker counts every type once. `--composite false` drops the restored
 * buildinfo of a composite project, whose warm count would be 0.
 */
export const WORK_COUNT_ARGS = Object.freeze([
  '--extendedDiagnostics',
  '--checkers',
  '1',
  '--composite',
  'false',
]);

const COUNTS = {
  Files: 'files',
  Types: 'types',
  Instantiations: 'instantiations',
};
const TIMES = {
  'I/O Read time': 'ioReadMs',
  'I/O Write time': 'ioWriteMs',
  'Parse time': 'parseMs',
  'ResolveModule time': 'resolveModuleMs',
  'ResolveTypeReference time': 'resolveTypeReferenceMs',
  'ResolveLibrary time': 'resolveLibraryMs',
  'Program time': 'programMs',
  'Bind time': 'bindMs',
  'Check time': 'checkMs',
  'Emit time': 'emitMs',
  'Total time': 'totalMs',
};

/** Only fixed labels and finite numeric values can enter the bounded receipt.
 * Sharded runs repeat each label: work adds up, memory is the largest heap.
 * @param {string} output
 */
export function parseWebTestTypecheckMetrics(output) {
  /** @type {Record<string, number>} */
  const metrics = {};
  for (const line of output.split('\n')) {
    const match = /^([^:]+):\s*(\d+(?:\.\d+)?)\s*(s|K)?\s*$/.exec(line);
    if (!match) continue;
    const [, label, raw, unit] = match;
    const key =
      unit === 's' && Object.hasOwn(TIMES, label)
        ? TIMES[label]
        : !unit && Object.hasOwn(COUNTS, label)
          ? COUNTS[label]
          : null;
    const metric = label === 'Memory used' && unit === 'K' ? 'memoryK' : key;
    const value = Number(raw) * (unit === 's' ? 1000 : 1);
    if (metric && Number.isFinite(value) && value <= Number.MAX_SAFE_INTEGER) {
      const prior = metrics[metric];
      const next =
        prior === undefined
          ? value
          : metric === 'memoryK'
            ? Math.max(prior, value)
            : prior + value;
      if (next <= Number.MAX_SAFE_INTEGER) metrics[metric] = next;
    }
  }
  return metrics;
}

/** @param {string | null} file @param {typeof statSync} stat */
function buildInfoState(file, stat) {
  if (!file) return { path: null, state: 'unobserved', bytes: null };
  try {
    const info = stat(file);
    return {
      path: WEB_TEST_BUILDINFO,
      state: info.isFile() ? 'present' : 'not-file',
      bytes: info.isFile() ? Number(info.size) : null,
    };
  } catch (error) {
    return {
      path: WEB_TEST_BUILDINFO,
      state:
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'ENOENT'
          ? 'missing'
          : 'unreadable',
      bytes: null,
    };
  }
}

/**
 * @param {typeof import('../typecheck-scripts.mjs').runTscProject} runTsc
 * @param {string | null} buildInfoFile Null for a non-default project override.
 * @param {{ stat?: typeof statSync, write?: (line: string) => void, workCount?: boolean }} [options]
 * @returns {typeof import('../typecheck-scripts.mjs').runTscProject}
 */
export function withWebTestTypecheckDiagnostics(
  runTsc,
  buildInfoFile,
  options = {}
) {
  const report = (phase, output = '') => {
    try {
      const receipt = {
        phase,
        buildInfo: buildInfoState(buildInfoFile, options.stat ?? statSync),
        ...(phase === 'after'
          ? { metrics: parseWebTestTypecheckMetrics(output) }
          : {}),
      };
      (options.write ?? console.log)(
        WEB_TEST_DIAGNOSTICS_PREFIX + JSON.stringify(receipt)
      );
    } catch {
      // Observability must not replace any compiler result or gate verdict.
    }
  };
  return compilerOptions => {
    report('before');
    const result = runTsc({
      ...compilerOptions,
      extraArgs: [
        ...(compilerOptions.extraArgs ?? []),
        ...(options.workCount ? WORK_COUNT_ARGS : ['--extendedDiagnostics']),
      ],
    });
    report('after', result.output);
    return result;
  };
}

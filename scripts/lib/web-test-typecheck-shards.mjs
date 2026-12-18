/**
 * Serialized shards for the web tests typecheck (JOV-16698).
 *
 * One cold program over tsconfig.test.json needs ~9.4 GB of V8 heap (19.6k
 * files, Dec 2026), above the 8192 MB per-process ceiling. Splitting the root
 * files into contiguous sorted groups keeps each program near 6.7 GB; shards
 * run one after another so a single compiler heap is live at a time.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

const DIAGNOSTIC_HEADER = /^(.+?\(\d+,\d+\): error TS\d+):/;
const COMPILER_DIAGNOSTIC_STATUSES = new Set([0, 1, 2]);

/**
 * @param {readonly string[]} roots
 * @param {number} shardCount
 * @returns {string[][]}
 */
export function partitionTypecheckRoots(roots, shardCount) {
  const declarations = roots.filter(file => file.endsWith('.d.ts'));
  const sources = roots.filter(file => !file.endsWith('.d.ts')).sort();
  const count = Math.max(1, Math.min(shardCount, sources.length));
  const size = Math.ceil(sources.length / count);
  return Array.from({ length: count }, (_, index) => [
    ...declarations,
    ...sources.slice(index * size, (index + 1) * size),
  ]);
}

/** @param {string} output */
function diagnosticBlocks(output) {
  /** @type {{ key: string | null, text: string }[]} */
  const blocks = [];
  for (const line of output.split('\n')) {
    const header = DIAGNOSTIC_HEADER.exec(line);
    const previous = blocks.at(-1);
    if (header) blocks.push({ key: header[1], text: line });
    else if (previous?.key && /^\s+\S/.test(line)) previous.text += `\n${line}`;
    else blocks.push({ key: null, text: line });
  }
  return blocks;
}

/**
 * A source file reachable from several shards is checked by each of them, so
 * its diagnostics repeat. Keep each (location, code) as often as the single
 * shard that reported it most often; the message text is not part of the key
 * because union member order can differ between programs.
 * @param {readonly string[]} outputs
 */
export function mergeShardOutputs(outputs) {
  /** @type {Map<string, number>} */
  const emitted = new Map();
  const merged = [];
  for (const output of outputs) {
    /** @type {Map<string, number>} */
    const seen = new Map();
    for (const { key, text } of diagnosticBlocks(output)) {
      if (key === null) {
        if (text !== '') merged.push(text);
        continue;
      }
      const occurrence = (seen.get(key) ?? 0) + 1;
      seen.set(key, occurrence);
      if (occurrence > (emitted.get(key) ?? 0)) {
        emitted.set(key, occurrence);
        merged.push(text);
      }
    }
  }
  return merged.length ? `${merged.join('\n')}\n` : '';
}

/** @param {readonly number[]} statuses */
function combinedStatus(statuses) {
  const crash = statuses.find(
    status => !COMPILER_DIAGNOSTIC_STATUSES.has(status)
  );
  return crash ?? Math.max(...statuses);
}

/** @param {string} tsconfig @param {number} index */
export function shardTsconfigPath(tsconfig, index) {
  return resolve(
    dirname(tsconfig),
    '.cache',
    `tsconfig.test.shard-${index + 1}.json`
  );
}

/**
 * @param {string} tsconfig
 * @param {string | undefined} buildInfo
 * @param {number} index
 */
function shardBuildInfo(tsconfig, buildInfo, index) {
  if (!buildInfo) return undefined;
  const base = resolve(dirname(tsconfig), buildInfo);
  return index === 0 ? base : `${base}-${index + 1}`;
}

/**
 * @param {{
 *   shardCount: number,
 *   runTsc: typeof import('../typecheck-scripts.mjs').runTscProject,
 *   isFatal?: (output: string) => boolean,
 * }} config
 * @returns {typeof import('../typecheck-scripts.mjs').runTscProject}
 */
export function shardedTscRunner({
  shardCount,
  runTsc,
  isFatal = () => false,
}) {
  if (shardCount <= 1) return runTsc;
  return options => {
    const shown = runTsc({ ...options, extraArgs: ['--showConfig'] });
    /** @type {{ files?: string[], compilerOptions?: { tsBuildInfoFile?: string, types?: string[] } }} */
    let config;
    try {
      config = JSON.parse(shown.output);
    } catch {
      return {
        status: shown.status || 1,
        output: `[${options.prefix}] tsc --showConfig did not return the resolved project.\n${shown.output}`,
      };
    }
    const root = dirname(options.tsconfig);
    const roots = (config.files ?? []).map(file => resolve(root, file));
    const shards = partitionTypecheckRoots(roots, shardCount);
    const types = config.compilerOptions?.types?.map(type =>
      type.startsWith('.') ? resolve(root, type) : type
    );
    const outputs = [];
    const statuses = [];
    for (const [index, files] of shards.entries()) {
      const path = shardTsconfigPath(options.tsconfig, index);
      const tsBuildInfoFile = shardBuildInfo(
        options.tsconfig,
        config.compilerOptions?.tsBuildInfoFile,
        index
      );
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(
        path,
        `${JSON.stringify({
          extends: relative(dirname(path), options.tsconfig),
          compilerOptions: {
            ...(tsBuildInfoFile ? { tsBuildInfoFile } : {}),
            ...(types ? { types } : {}),
          },
          files,
          include: [],
        })}\n`
      );
      const result = runTsc({ ...options, tsconfig: path });
      if (isFatal(result.output)) return result;
      outputs.push(result.output);
      statuses.push(result.status ?? 1);
      if (!COMPILER_DIAGNOSTIC_STATUSES.has(result.status ?? 1)) break;
    }
    return {
      status: combinedStatus(statuses),
      output: mergeShardOutputs(outputs),
    };
  };
}

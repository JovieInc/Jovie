/** Chunk attribution for the existing route-JS guard; no budget policy changes. */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

/**
 * Drop the CI sourceMappingURL trailer. It is not executed code, and the
 * sibling map is not part of this budget.
 * @param {Buffer} bytes
 * @returns {Buffer}
 */
export function budgetJsBytes(bytes) {
  const source = bytes.toString('utf8');
  const stripped = source.replace(/\r?\n\/\/# sourceMappingURL=\S+\s*$/, '');
  return stripped === source ? bytes : Buffer.from(stripped);
}

/**
 * Only source identifiers leave the build. Maps and sourcesContent stay local.
 * @param {any} map
 * @returns {string[]}
 */
function mapSources(map) {
  if (Array.isArray(map.sections))
    return map.sections.flatMap(section => mapSources(section.map));
  if (
    !Array.isArray(map.sources) ||
    map.sources.some(source => typeof source !== 'string')
  )
    throw new Error('Invalid source map sources');
  return map.sources.map(source =>
    map.sourceRoot ? map.sourceRoot.replace(/\/$/, '') + '/' + source : source
  );
}

/** @returns {string[] | null} */
function readChunkSources(nextDir, file, bytes) {
  const mapName = bytes
    .toString('utf8')
    .match(/\/\/# sourceMappingURL=(\S+)\s*$/)?.[1];
  // Turbopack can give the map a separate hash. Resolve sibling files only.
  if (mapName && (!mapName.endsWith('.map') || basename(mapName) !== mapName))
    return null;
  const mapPath = mapName
    ? join(nextDir, dirname(file), mapName)
    : join(nextDir, file + '.map');
  try {
    return [
      ...new Set(mapSources(JSON.parse(readFileSync(mapPath, 'utf8')))),
    ].sort();
  } catch {
    return null;
  }
}

/** @typedef {{file: string, gzipBytes: number, sources: string[] | null}} Chunk */
/** @typedef {{route: string, gzipBytes: number, chunks: Chunk[]}} RouteEvidence */

/**
 * Explain only requested routes, using the same unique initial files and gzip -9
 * arithmetic as the guard. Dynamic chunks absent from the manifest stay absent.
 * @param {string} nextDir
 * @param {{route: string, files: Set<string>}[]} routeFiles
 * @param {Set<string>} requested
 */
export function chunkContributions(nextDir, routeFiles, requested) {
  /** @type {Map<string, RouteEvidence>} */
  const routes = new Map();
  /** @type {Map<string, Chunk>} */
  const contributions = new Map();
  for (const { route, files } of routeFiles) {
    if (!requested.has(route)) continue;
    const chunks = [...files]
      .map(file => {
        let chunk = contributions.get(file);
        if (!chunk) {
          const bytes = readFileSync(join(nextDir, file));
          chunk = {
            file,
            gzipBytes: gzipSync(budgetJsBytes(bytes), { level: 9 }).length,
            sources: readChunkSources(nextDir, file, bytes),
          };
          contributions.set(file, chunk);
        }
        return chunk;
      })
      .sort(
        (a, b) => b.gzipBytes - a.gzipBytes || a.file.localeCompare(b.file)
      );
    const gzipBytes = chunks.reduce((sum, chunk) => sum + chunk.gzipBytes, 0);
    // Parallel-route manifests can name the same URL: explain its heaviest
    // measured entry, never an artificial union of mutually exclusive chunks.
    if (!routes.has(route) || gzipBytes > routes.get(route).gzipBytes)
      routes.set(route, { route, gzipBytes, chunks });
  }
  return [...routes.values()];
}

const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

/** @param {RouteEvidence[]} routes */
export function routeJsArtifact(nextDir, routes) {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: WEB_DIR,
    encoding: 'utf8',
  });
  return {
    schema: 'jovie.route-js-attribution/v1',
    build: {
      repository: process.env.GITHUB_REPOSITORY ?? 'JovieInc/Jovie',
      head: head.status === 0 ? head.stdout.trim() : null,
      buildId: existsSync(join(nextDir, 'BUILD_ID'))
        ? readFileSync(join(nextDir, 'BUILD_ID'), 'utf8').trim()
        : null,
      node: process.version,
      next: readNextVersion(),
      ci: {
        workflow: process.env.GITHUB_WORKFLOW ?? null,
        job: process.env.GITHUB_JOB ?? null,
        runId: process.env.GITHUB_RUN_ID ?? null,
        runAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
        event: process.env.GITHUB_EVENT_NAME ?? null,
        os: process.platform,
        arch: process.arch,
      },
    },
    routes,
  };
}

function readNextVersion() {
  try {
    return JSON.parse(
      readFileSync(join(WEB_DIR, 'node_modules/next/package.json'), 'utf8')
    ).version;
  } catch {
    return null;
  }
}

/**
 * Match groups of chunks by their exact nonempty source sets. A split or
 * changed source set stays unmatched. A gzip delta belongs to the chunk group,
 * since compression does not give each module an independent gzip size.
 * @param {RouteEvidence} current
 * @param {RouteEvidence} baseline
 */
export function compareRouteJs(current, baseline) {
  if (current.route !== baseline.route)
    throw new Error('Cannot compare different routes');
  /** @param {RouteEvidence} row */
  const summarize = row => {
    const bySources = new Map();
    const sources = new Set();
    const unavailable = [];
    for (const chunk of row.chunks) {
      if (chunk.sources === null) {
        unavailable.push(chunk.file);
        continue;
      }
      if (!chunk.sources.length) continue;
      for (const source of chunk.sources) sources.add(source);
      const key = JSON.stringify(chunk.sources);
      const group = bySources.get(key) ?? { files: [], gzipBytes: 0 };
      group.files.push(chunk.file);
      group.gzipBytes += chunk.gzipBytes;
      bySources.set(key, group);
    }
    return { bySources, sources, unavailable };
  };
  const before = summarize(baseline);
  const after = summarize(current);
  return {
    gzipDeltaBytes: current.gzipBytes - baseline.gzipBytes,
    unavailable: { baseline: before.unavailable, current: after.unavailable },
    sourceChanges:
      before.unavailable.length || after.unavailable.length
        ? null
        : {
            added: [...after.sources]
              .filter(source => !before.sources.has(source))
              .sort(),
            removed: [...before.sources]
              .filter(source => !after.sources.has(source))
              .sort(),
          },
    matched: [...after.bySources]
      .flatMap(([key, group]) => {
        const previous = before.bySources.get(key);
        return previous
          ? [
              {
                sources: JSON.parse(key),
                baselineFiles: previous.files,
                currentFiles: group.files,
                gzipDeltaBytes: group.gzipBytes - previous.gzipBytes,
              },
            ]
          : [];
      })
      .sort((a, b) => Math.abs(b.gzipDeltaBytes) - Math.abs(a.gzipDeltaBytes)),
  };
}

/**
 * Report attribution separately from the budget verdict.
 * @param {string} nextDir
 * @param {(directory: string) => {route: string, files: Set<string>}[]} collectDiagnosticFiles
 * @param {Set<string>} explain
 * @param {string | undefined} artifactPath
 */
export function reportRouteContributions(
  nextDir,
  collectDiagnosticFiles,
  explain,
  artifactPath
) {
  if (explain.size) {
    try {
      const routes = chunkContributions(
        nextDir,
        collectDiagnosticFiles(nextDir),
        explain
      );
      for (const row of routes) {
        console.error(
          `Initial JS contributors for ${row.route} (${row.gzipBytes} gzip bytes):`
        );
        for (const chunk of row.chunks.slice(0, 5)) {
          const sources =
            chunk.sources === null
              ? 'source map unavailable'
              : chunk.sources.length + ' sources';
          console.error(
            `  ${chunk.gzipBytes} gzip bytes  ${chunk.file} (${sources})`
          );
        }
      }
      if (artifactPath && routes.length) {
        const artifact = routeJsArtifact(nextDir, routes);
        writeFileSync(artifactPath, JSON.stringify(artifact) + '\n');
      }
    } catch (error) {
      console.error(
        '::warning::Route JS diagnostics unavailable: ' + error.message
      );
    }
  }
}

export function printRows(rows) {
  for (const row of rows) {
    const mark = row.ok ? 'ok  ' : row.budgetKb === null ? 'NEW ' : 'OVER';
    console.log(
      `${mark} ${String(row.gzipKb).padStart(5)} / ${String(row.budgetKb ?? '-').padStart(5)} KB gz  ${row.route}`
    );
  }
}

/**
 * JOV-8561: the per-route-group table. One row per route-budgets.json group:
 * worst measured route against the group's own operative baseline, with the
 * group target from route-budgets.json alongside it.
 */
export function printGroupRows(groups) {
  console.log('\nRoute-group initial-JS budgets (JOV-8561)');
  for (const row of groups.rows) {
    const mark = row.ok ? 'ok  ' : 'OVER';
    console.log(
      `${mark} ${String(row.worstKb).padStart(5)} / ${String(row.baselineKb).padStart(5)} KB gz  ${row.group} group (target ${row.targetKb} KB; ${row.routes} routes; worst ${row.worstRoute})`
    );
  }
}

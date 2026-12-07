import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, expect, it } from 'vitest';
import { cleanupFixtures, fixtureRoots } from './route-js-budget-fixtures';
import { compareRouteJs } from './route-js-diagnostics.mjs';
import { explainRouteJs } from './route-js-explain.mjs';

afterEach(cleanupFixtures);

it('attributes only initial route chunks, deduplicating shared entries and sources', () => {
  const nextDir = mkdtempSync(join(tmpdir(), 'route-js-explain-'));
  fixtureRoots.push(nextDir);
  const chunks = join(nextDir, 'static/chunks');
  const manifest = join(nextDir, 'server/app/app/admin/room');
  mkdirSync(chunks, { recursive: true });
  mkdirSync(manifest, { recursive: true });
  const writeManifest = (shared: string) => {
    writeFileSync(
      join(nextDir, 'build-manifest.json'),
      JSON.stringify({ rootMainFiles: [shared] })
    );
    writeFileSync(
      join(manifest, 'page_client-reference-manifest.js'),
      `globalThis.__RSC_MANIFEST = ${JSON.stringify({
        '/app/admin/room/page': {
          entryJSFiles: {
            layout: [shared],
            page: ['static/chunks/room.js'],
          },
        },
      })}`
    );
  };
  writeManifest('static/chunks/shared.js');
  writeFileSync(
    join(chunks, 'shared.js'),
    'shared();\n//# sourceMappingURL=different-hash.js.map\n'
  );
  writeFileSync(
    join(chunks, 'different-hash.js.map'),
    JSON.stringify({
      sources: ['shared.ts', 'shared.ts'],
    })
  );
  writeFileSync(join(chunks, 'room.js'), 'room();');
  writeFileSync(join(chunks, 'unrelated.js'), 'marketing();');
  writeFileSync(
    join(chunks, 'unrelated.js.map'),
    JSON.stringify({ sources: ['lazy.ts'] })
  );
  writeFileSync(join(chunks, 'room.js.map'), 'malformed map');
  const rows = explainRouteJs(nextDir, '/app/admin/room');
  expect(rows).toHaveLength(2);
  expect(rows.find(row => row.file.endsWith('shared.js'))).toEqual({
    file: 'static/chunks/shared.js',
    gzipBytes: gzipSync('shared();', { level: 9 }).length,
    sources: ['shared.ts'],
  });
  expect(rows.find(row => row.file.endsWith('room.js'))?.sources).toBeNull();
  renameSync(join(chunks, 'shared.js'), join(chunks, 'changed-hash.js'));
  writeManifest('static/chunks/changed-hash.js');
  writeFileSync(
    join(chunks, 'changed-hash.js'),
    'shared();otherFunction();\n//# sourceMappingURL=different-hash.js.map\n'
  );
  const route = '/app/admin/room';
  const current = explainRouteJs(nextDir, route);
  const total = (chunks: typeof rows) =>
    chunks.reduce((sum, chunk) => sum + chunk.gzipBytes, 0);
  const delta = total(current) - total(rows);
  expect(delta).toBeGreaterThan(0);
  expect(
    compareRouteJs(
      { route, gzipBytes: total(current), chunks: current },
      { route, gzipBytes: total(rows), chunks: rows }
    )
  ).toEqual({
    gzipDeltaBytes: delta,
    unavailable: {
      baseline: ['static/chunks/room.js'],
      current: ['static/chunks/room.js'],
    },
    sourceChanges: null,
    matched: [
      {
        sources: ['shared.ts'],
        baselineFiles: ['static/chunks/shared.js'],
        currentFiles: ['static/chunks/changed-hash.js'],
        gzipDeltaBytes: delta,
      },
    ],
  });
  expect(() => explainRouteJs(nextDir, '/app/missing')).toThrow(
    'No client manifest'
  );
});

import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { materializeApp } from '../scripts/materialize-app.mjs';

describe('independent application source export', () => {
  it.each(['jovie', 'summer'])(
    'exports only allowlisted %s source with checksums and no shared workspace install',
    identity => {
      const directory = mkdtempSync(join(tmpdir(), 'eve-app-export-'));
      const destination = join(directory, identity);
      try {
        const receipt = materializeApp(identity, destination);
        expect(receipt.status).toBe('prepared-not-commissioned');
        expect(receipt.sourceCommit).toMatch(/^[a-f0-9]{40}$/u);
        expect(existsSync(join(destination, 'pnpm-lock.yaml'))).toBe(true);
        expect(
          existsSync(join(destination, 'tests/prompt-prefix-stability.test.ts'))
        ).toBe(true);
        const manifest = JSON.parse(
          readFileSync(join(destination, 'package.json'), 'utf8')
        );
        const patches = {
          '@mapbox/node-pre-gyp@2.0.3':
            'patches/@mapbox+node-pre-gyp@2.0.3.patch',
          '@vercel/container@8.2.2': 'patches/@vercel+container@8.2.2.patch',
        };
        expect(manifest.pnpm.patchedDependencies).toEqual(patches);
        for (const patch of Object.values(patches)) {
          expect(receipt.sourcePaths[patch]).toBeDefined();
          expect(receipt.files[patch]).toEqual(receipt.sourcePaths[patch]);
        }
        // Eve 0.63 retired task_update; an orphan disableTool slot fails
        // discovery before the generated agent can enforce its tool boundary.
        expect(
          existsSync(join(destination, 'agent/tools/task_update.ts'))
        ).toBe(false);
        // Eve 0.66 retired the default ask_question and todo tools; orphan
        // disableTool slots fail discovery the same way task_update did.
        expect(
          existsSync(join(destination, 'agent/tools/ask_question.ts'))
        ).toBe(false);
        expect(existsSync(join(destination, 'agent/tools/todo.ts'))).toBe(
          false
        );
        // Eve requires connection_search when connections exist; this export
        // declares none, and its real compiler proof must expose no tools.
        expect(
          existsSync(join(destination, 'agent/tools/connection_search.ts'))
        ).toBe(false);
        expect(existsSync(join(destination, 'agent/connections'))).toBe(false);
        // Eve 0.70 reserves task_cancel and task_wait for built-in task
        // tools; an authored file at either path fails compilation, so the
        // export must not carry the former disableTool stub.
        expect(
          existsSync(join(destination, 'agent/tools/task_cancel.ts'))
        ).toBe(false);
        expect(existsSync(join(destination, '.env'))).toBe(false);
        expect(
          JSON.parse(readFileSync(join(destination, 'package.json'), 'utf8'))
            .scripts.release
        ).toBe(
          identity === 'jovie' ? 'node scripts/jovie-release.mjs' : undefined
        );
        const other = identity === 'summer' ? 'jovie' : 'summer';
        expect(existsSync(join(destination, `identities/${other}`))).toBe(
          false
        );
        for (const [path, hash] of Object.entries(receipt.files)) {
          expect(
            createHash('sha256')
              .update(readFileSync(join(destination, path)))
              .digest('hex')
          ).toBe(hash.sha256);
          if (path.startsWith('agent/'))
            expect(readFileSync(join(destination, path), 'utf8')).not.toMatch(
              /(?:apps\/web|@\/lib\/db)/u
            );
        }
        const health = readFileSync(
          join(destination, 'agent/channels/runtime-health.ts'),
          'utf8'
        );
        expect(health).toContain('resolveRuntimeHealthStatus');
        expect(health).not.toMatch(/status:\s*['"]commissioned['"]/u);
        expect(
          existsSync(
            join(destination, 'agent/lib/runtime-commissioning-health.ts')
          )
        ).toBe(true);
        expect(
          readFileSync(join(destination, 'scripts/check-built-app.mjs'), 'utf8')
        ).toContain("status: 'uncommissioned'");
        if (identity === 'summer') {
          const contractDirectory = join(
            destination,
            'vendor/agent-transport-contracts'
          );
          const entrypoint = readFileSync(
            join(contractDirectory, 'index.ts'),
            'utf8'
          );
          expect(entrypoint).toContain("export * from './symphony-outage.js'");
          expect(entrypoint).toContain(
            "export * from './provider-attempt-receipt.js'"
          );
          expect(entrypoint).toContain(
            "export * from './provider-incident.js'"
          );
          for (const [, target] of entrypoint.matchAll(
            /from ['"](\.\/[^'"]+)['"]/gu
          ))
            expect(
              existsSync(
                join(contractDirectory, `${target.replace(/\.js$/u, '')}.ts`)
              )
            ).toBe(true);
          expect(
            receipt.files[
              'vendor/agent-transport-contracts/provider-attempt-receipt.ts'
            ]
          ).toBeDefined();
          expect(
            receipt.files[
              'vendor/agent-transport-contracts/provider-incident.ts'
            ]
          ).toBeDefined();
          expect(
            receipt.files['vendor/agent-transport-contracts/symphony-outage.ts']
          ).toBeDefined();

          expect(
            readFileSync(join(destination, 'agent/channels/eve.ts'), 'utf8')
          ).toContain('disableRoute()');
          expect(
            existsSync(
              join(destination, 'agent/tools/jovie_capability_manifest.ts')
            )
          ).toBe(false);
          expect(
            readFileSync(
              join(destination, 'agent/lib/vercel-blob-shadow-store.ts'),
              'utf8'
            ).match(/token: summerStoreToken\(\)/gu)
          ).toHaveLength(5);
        } else
          expect(existsSync(join(destination, 'agent/schedules'))).toBe(false);
        expect(() => materializeApp(identity, destination)).toThrow(
          'destination must not exist'
        );
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  );
  it('rejects unknown identities before writing', () => {
    expect(() => materializeApp('ovie', '/unused')).toThrow(
      'unknown application'
    );
  });
});

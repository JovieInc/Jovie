import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface EveInfo {
  status: string;
  diagnostics: {
    errors: number;
    warnings: number;
  };
  skills: string[];
  tools: string[];
  subagents: string[];
  schedules: string[];
  channels: Array<{
    name: string;
    kind: string | null;
    method: string;
    urlPath: string;
  }>;
}

const pilotRoot = process.cwd();

/**
 * Eve 0.39 compiles the primary model's context window from AI Gateway
 * metadata. `openai/gpt-5.4-mini` was built in; `zai/glm-5.3-flash` is not,
 * so `eve info` would fetch the Gateway catalog. The smoke test is offline by
 * contract, so seed Eve's app-local catalog cache (`.eve/cache/model-catalog.json`,
 * schema `eve-model-catalog-cache` v2, 24h TTL) with the published Gateway
 * metadata for the Summer speaker model instead of calling the live Gateway.
 * Source: https://vercel.com/ai-gateway/models/glm-5.3-flash
 * (context window 1,048,576; maximum output tokens 1,048,576).
 */
const SUMMER_SPEAKER_MODEL = 'zai/glm-5.3-flash';
const GATEWAY_MODEL_CATALOG_CACHE = {
  fetchedAt: new Date().toISOString(),
  kind: 'eve-model-catalog-cache',
  models: [
    {
      slug: SUMMER_SPEAKER_MODEL,
      providers: [
        {
          provider: 'zai',
          providerModelId: 'glm-5.3-flash',
          contextWindowTokens: 1_048_576,
          maxOutputTokens: 1_048_576,
        },
      ],
    },
  ],
  providerAliases: {},
  version: 2,
};

function seedOfflineModelCatalog(appRoot: string): void {
  const cacheDir = join(appRoot, '.eve', 'cache');
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(
    join(cacheDir, 'model-catalog.json'),
    `${JSON.stringify(GATEWAY_MODEL_CATALOG_CACHE, null, 2)}\n`
  );
}

describe('Eve framework smoke', () => {
  it('pins the Summer speaker model the offline catalog seed describes', () => {
    const agentSource = readFileSync(
      resolve(pilotRoot, 'agent/agent.ts'),
      'utf8'
    );

    expect(agentSource).toContain(`model: '${SUMMER_SPEAKER_MODEL}'`);
  });

  it('pins the deployment CLI used by the isolated pilot workflow', () => {
    const manifest = JSON.parse(
      readFileSync(resolve(pilotRoot, 'package.json'), 'utf8')
    ) as { devDependencies?: Record<string, string> };

    expect(manifest.devDependencies?.vercel).toBe('59.23.2');
  });

  it('discovers Eve with Summer presentation and Photon channels offline', () => {
    const isolatedRoot = mkdtempSync(join(tmpdir(), 'jovie-eve-smoke-'));
    const networkSentinel = join(isolatedRoot, 'network-blocked');

    try {
      cpSync(resolve(pilotRoot, 'agent'), join(isolatedRoot, 'agent'), {
        recursive: true,
      });
      const isolatedLoop = join(
        isolatedRoot,
        'agent/lib/summer-bottleneck-loop.ts'
      );
      writeFileSync(
        isolatedLoop,
        readFileSync(isolatedLoop, 'utf8').replace(
          '../../../../packages/agent-transport-contracts/prediction-receipt',
          './prediction-receipt'
        )
      );
      copyFileSync(
        resolve(
          pilotRoot,
          '../../packages/agent-transport-contracts/prediction-receipt.ts'
        ),
        join(isolatedRoot, 'agent/lib/prediction-receipt.ts')
      );
      const identities = resolve(pilotRoot, 'identities');
      if (existsSync(identities)) {
        cpSync(identities, join(isolatedRoot, 'identities'), {
          recursive: true,
        });
      }
      symlinkSync(
        resolve(pilotRoot, 'node_modules'),
        join(isolatedRoot, 'node_modules'),
        'dir'
      );
      copyFileSync(
        resolve(pilotRoot, 'package.json'),
        join(isolatedRoot, 'package.json')
      );
      seedOfflineModelCatalog(isolatedRoot);

      const output = execFileSync('eve', ['info', '--json'], {
        cwd: isolatedRoot,
        encoding: 'utf8',
        env: {
          EVE_SMOKE_NETWORK_SENTINEL: networkSentinel,
          EVE_TELEMETRY_DISABLED: '1',
          NODE_OPTIONS: `--import=${resolve(pilotRoot, 'tests/deny-network.mjs')}`,
          PATH: process.env.PATH,
        },
      });
      const jsonStart = output.indexOf('{');

      expect(jsonStart).toBeGreaterThanOrEqual(0);

      const info = JSON.parse(output.slice(jsonStart)) as EveInfo;

      expect(info).toMatchObject({
        status: 'ready',
        diagnostics: { errors: 0, warnings: 0 },
        skills: ['jovie-action-boundary'],
        subagents: [],
      });
      // Dynamic metadata is omitted for founder conversation turns. No static
      // framework tool may remain callable, including newly added defaults.
      expect(info.tools).toEqual([]);
      expect(info.schedules).toContain('summer-bottleneck-heartbeat');
      expect(info.schedules).toContain('summer-liveness-heartbeat');

      // Eve 0.47 ships additional built-in HTTP channels (the `home` landing
      // surface, `/eve/v1/health`, connection callbacks, activity/task-input
      // webhooks). Pin the pilot-owned channels plus the core session
      // protocol; the framework's volatile extras are not part of this
      // contract. Eve 1.x reports an adapter kind only for adapters that
      // declare one (the core protocol is `http`), so pilot channels are
      // pinned by name, method and path.
      const route = (name: string, method: string, urlPath: string) =>
        `${name} ${method} ${urlPath}`;
      const routes = new Set(
        info.channels.map(c => route(c.name, c.method, c.urlPath))
      );
      const eveRoutes = new Set(
        info.channels
          .filter(c => c.kind === 'http')
          .map(c => route(c.name, c.method, c.urlPath))
      );
      const coreProtocol = [
        route('eve', 'GET', '/eve/v1/info'),
        route('eve', 'POST', '/eve/v1/session'),
        route('eve', 'POST', '/eve/v1/session/:sessionId'),
        route('eve', 'POST', '/eve/v1/session/:sessionId/cancel'),
        route('eve', 'POST', '/eve/v1/session/:sessionId/compact'),
        route('eve', 'POST', '/eve/v1/session/:sessionId/clear'),
        route('eve', 'POST', '/eve/v1/session/:sessionId/reset'),
        route('eve', 'GET', '/eve/v1/session/:sessionId/stream'),
        route(
          'eve',
          'GET',
          '/eve/v1/session/:parentSessionId/subagents/:callId/:childSessionId/stream'
        ),
      ];
      const pilotChannels = [
        route('photon', 'GET', '/eve/v1/photon'),
        route('photon', 'POST', '/eve/v1/photon'),
        route(
          'summer-shadow',
          'POST',
          '/ovie/v1/summer-shadow/conversation/events'
        ),
        route(
          'summer-shadow',
          'GET',
          '/ovie/v1/summer-shadow/conversation/events/:eventId/result'
        ),
        route('summer-shadow', 'POST', '/ovie/v1/summer-shadow/events'),
        route(
          'summer-shadow',
          'GET',
          '/ovie/v1/summer-shadow/sessions/:sessionId/stream'
        ),
        route('telegram', 'POST', '/eve/v1/telegram'),
      ];
      expect(coreProtocol.filter(r => !eveRoutes.has(r))).toEqual([]);
      expect(pilotChannels.filter(r => !routes.has(r))).toEqual([]);
      // Eve 0.39 discovery is offline. The hook would write this file if
      // fetch ran; a missing sentinel means no network attempt.
      expect(existsSync(networkSentinel)).toBe(false);
    } finally {
      rmSync(isolatedRoot, { force: true, recursive: true });
    }
  }, 20_000);
});

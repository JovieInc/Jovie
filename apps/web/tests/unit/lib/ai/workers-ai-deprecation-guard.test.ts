import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AI_ROUTING } from '@/lib/ai/routing';
import { WORKERS_AI_MODEL_MAP } from '@/lib/ai/workers-ai';

/**
 * Deprecated Workers AI model guard (JOV-13141).
 *
 * Cloudflare refreshes the Workers AI catalog and retires models with no
 * runtime warning: requests to a retired model fail 410 Gone (error 5028)
 * from the retirement date on. This test pins the checked-in retirement
 * ledger and fails the moment any model we default to, route to, or
 * allowlist on Workers AI is on it, so the next catalog refresh is caught
 * in CI instead of in production.
 *
 * Ledger: `modelFamilies.retired` in ops/registry/capacity.json (the one
 * model map; source, announced 2026-11-05, effective 2026-11-20:
 * https://developers.cloudflare.com/changelog/post/2026-11-05-planned-model-deprecations/).
 * When Cloudflare announces the next retirement wave, append the new ids
 * there with their retirement dates; do not remove old rows (history keeps
 * the guard honest for anything resurrected from an old branch). The company
 * model-pin guard fails any other file that names a ledger id.
 *
 * Known-deprecated ids still referenced outside the guarded surfaces, with
 * open successor decisions tracked in JOV-13150 (the changelog lists NO
 * per-model successor for any retired LLM):
 * - @cf/deepseek-ai/deepseek-v4-pro-0813 — the helpfulness eval's calibrated
 *   strong judge (apps/web/tests/eval/helpfulness/workers-ai.ts); breaks at
 *   the cutoff until a successor is picked and recalibrated (no v4.1 pro
 *   exists in the catalog as of 2026-11-19).
 * - @cf/zai-org/glm-5.2 — only ever referenced in routing.json's hermes note
 *   (follow-up voided by the retirement); live Hermes is gateway-only
 *   zai/glm-5.2, a different channel.
 * - @cf/moonshotai/kimi-k2.6 — historical fixture row only
 *   (runner.ci.test.ts gbrain metric-page test), no live usage.
 */
const CAPACITY = JSON.parse(
  readFileSync(
    new URL('../../../../../../ops/registry/capacity.json', import.meta.url),
    'utf8'
  )
) as {
  modelFamilies: {
    retired: ReadonlyArray<{ id: string; retiredOn: string }>;
  };
};

const DEPRECATED_WORKERS_AI_MODELS = CAPACITY.modelFamilies.retired.filter(
  entry => entry.id.startsWith('@cf/')
);

const DEPRECATED_IDS = new Map(
  DEPRECATED_WORKERS_AI_MODELS.map(entry => [entry.id, entry.retiredOn])
);

function expectNotRetired(modelId: string, surface: string): void {
  const retiredOn = DEPRECATED_IDS.get(modelId);
  expect(
    retiredOn,
    `${surface} uses Workers AI model "${modelId}", which Cloudflare retired on ${retiredOn ?? ''} (410 Gone from that date). Swap it to a live catalog model and update the retirement ledger if this is a new wave.`
  ).toBeUndefined();
}

describe('Workers AI deprecated-model guard (JOV-13141)', () => {
  it('keeps the 2026-11-20 retirement wave in the ledger', () => {
    expect(DEPRECATED_WORKERS_AI_MODELS.length).toBeGreaterThanOrEqual(24);
    expect(DEPRECATED_IDS.get('@cf/zai-org/glm-5.3-flash')).toBe('2026-11-20');
  });

  it('never maps a Gateway model to a retired Workers AI twin', () => {
    for (const [gatewayId, workersId] of Object.entries(WORKERS_AI_MODEL_MAP)) {
      expectNotRetired(
        workersId,
        `WORKERS_AI_MODEL_MAP["${gatewayId}"] (apps/web/lib/ai/workers-ai.ts)`
      );
    }
  });

  it('routes no caller to a retired Workers AI model', () => {
    for (const caller of AI_ROUTING.callers) {
      for (const model of caller.models) {
        if (!model.startsWith('@cf/')) continue;
        expectNotRetired(model, `routing.json caller "${caller.id}"`);
      }
    }
  });

  it('allowlists no retired model on the Workers AI relay', () => {
    // The relay (infra/workers-ai-relay) is its own package with no @/ alias,
    // so read its source and check every @cf/ id literal it declares — this
    // covers ALLOWED_MODELS and EMBEDDING_MODELS together and catches future
    // additions to either.
    const relaySource = readFileSync(
      new URL(
        '../../../../../../infra/workers-ai-relay/src/index.ts',
        import.meta.url
      ),
      'utf8'
    );
    const relayIds = [
      ...new Set(relaySource.match(/'@cf\/[a-z0-9./-]+'/gu) ?? []),
    ].map(literal => literal.slice(1, -1));
    expect(relayIds.length).toBeGreaterThan(0);
    for (const modelId of relayIds) {
      expectNotRetired(modelId, 'the workers-ai-relay allowlist');
    }
  });
});

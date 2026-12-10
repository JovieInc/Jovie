import { join, resolve } from 'node:path';

import { beforeAll, describe, expect, it, vi } from 'vitest';

// The workspace Sentry mock calls startSpan's callback without a span, which
// the Spotify client dereferences. Give the span a no-op implementation so the
// real client can run under replay.
vi.mock('@sentry/nextjs', () => {
  const span = {
    setAttribute() {},
    setStatus() {},
    setData() {},
    end() {},
  };
  return {
    startSpan: (_options: unknown, callback: (value: unknown) => unknown) =>
      callback(span),
    startInactiveSpan: () => span,
    getActiveSpan: () => undefined,
    captureException: () => {},
    captureMessage: () => {},
    captureRequestError: () => {},
    captureRouterTransitionStart: () => {},
    addBreadcrumb: () => {},
    withScope: (callback: (scope: unknown) => void) =>
      callback({ setTag() {}, setExtra() {}, setLevel() {} }),
    setTag() {},
    setExtra() {},
    setUser() {},
    setContext() {},
    init() {},
    getClient: () => undefined,
    getCurrentScope: () => ({ setTag() {}, setExtra() {}, setLevel() {} }),
  };
});

import { type LoadedCase, loadCorpus } from './corpus';
import { runCorpus } from './runner';

const corpusRoot = join(resolve(import.meta.dirname), '__fixtures__', 'corpus');

async function subset(ids: readonly string[]): Promise<LoadedCase[]> {
  const corpus = await loadCorpus(corpusRoot);
  return corpus.cases.filter(entry => ids.includes(entry.doc.id));
}

describe('corpus runner', () => {
  // One full pass serves every assertion below; a second pass would only add
  // wall-clock time to CI.
  let run: Awaited<ReturnType<typeof runCorpus>>;
  let corpus: Awaited<ReturnType<typeof loadCorpus>>;
  beforeAll(async () => {
    corpus = await loadCorpus(corpusRoot);
    run = await runCorpus({ corpus });
  }, 60_000);
  it('replays the seed corpus end to end with zero network', () => {
    const byId = new Map(run.observations.map(entry => [entry.id, entry]));

    expect(run.misses).toEqual([]);
    expect(run.blockedNetworkCalls).toBe(0);
    expect(run.observations).toHaveLength(corpus.cases.length);

    expect(byId.get('S1-0001')?.observed.status).toBe('resolved');
    expect(byId.get('S1-0001')?.observed.links).toContain('spotify');
    expect(byId.get('S5-0001')?.observed.status).toBe('ambiguous');
    expect(byId.get('S7-0001')?.observed.status).toBe('no_match');
    expect(byId.get('S7-0002')?.observed.status).toBe('invalid_input');
    expect(byId.get('S7-0002')?.calls).toBe(0);

    // Every output validated against the published read contract.
    expect(run.scorecard.metrics.B3?.value).toBe(1);
    expect(run.scorecard.metrics.D5?.value).toBe(0);
    expect(run.scorecard.metrics.D1?.value).toBeGreaterThan(0);
    expect(run.manifest.corpus.cases).toBe(corpus.cases.length);
  });

  it('classifies the outage cases the baseline actually produces', () => {
    const byId = new Map(run.observations.map(entry => [entry.id, entry]));
    // Apple throttles: a thinner link set with no flag is a silent failure.
    expect(byId.get('S8-0001')?.silentFailure).toBe(true);
    // MusicBrainz hangs but contributes nothing, so the answer is unchanged.
    expect(byId.get('S8-0002')?.silentFailure).toBe(false);
    // Every catalogue down is an upstream error, never a clean absence.
    expect(byId.get('S8-0004')?.observed.status).toBe('upstream_error');
    expect(byId.get('S8-0004')?.silentFailure).toBe(false);
    expect(run.scorecard.guardrailsTripped).toContain('B5');
  });

  it('is byte-identical across two runs in one process', async () => {
    const corpus = {
      ...(await loadCorpus(corpusRoot)),
      cases: await subset(['S1-0001', 'S5-0001', 'S8-0001']),
    };
    const first = await runCorpus({ corpus });
    const second = await runCorpus({ corpus });
    expect(second.reportHash).toBe(first.reportHash);
    expect(second.markdown).toBe(first.markdown);
    expect(second.manifest.deterministic_hash).toBe(
      first.manifest.deterministic_hash
    );
  }, 30_000);

  it('lets a seam replace the resolver for a deterministic unit case', async () => {
    const run = await runCorpus({
      corpus: {
        ...(await loadCorpus(corpusRoot)),
        cases: await subset(['S1-0001']),
      },
      resolve: async () => ({
        status: 'ambiguous',
        entity: { title: null, artist: null, isrc: null, upc: null },
        links: [],
        contractOk: true,
      }),
    });
    expect(run.observations[0]?.observed.status).toBe('ambiguous');
    expect(run.observations[0]?.calls).toBe(0);
    expect(run.observations[0]?.latencyMs).toBe(0);
  }, 30_000);
});

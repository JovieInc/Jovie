import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  acceptable,
  judge,
  LOOP_PATH,
  metrics,
  observe,
  percentile,
  ratchet,
  scoreCase,
} from './release-gate.mjs';

const link = (code: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    status: 'existing',
    pageUrl: 'https://jov.ie/l/abc',
    code,
    title: 'Never Gonna Give You Up',
    artist: 'Rick Astley',
    providers: [
      {
        key: 'spotify',
        label: 'Spotify',
        url: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
      },
      {
        key: 'apple_music',
        label: 'Apple Music',
        url: 'https://music.apple.com/us/song/123',
      },
    ],
    ...extra,
  });

const linkCase = (id: string, crossProvider?: string) => ({
  id,
  input: id,
  expect: {
    kind: 'link',
    code: 'abc',
    pageUrl: 'https://jov.ie/l/abc',
    title: 'Never Gonna Give You Up',
    artist: 'Rick Astley',
    ...(crossProvider ? { crossProvider } : {}),
  },
});

describe('scoreCase', () => {
  it('accepts the same link for every input of one recording and checks the other provider', () => {
    const a = scoreCase(
      linkCase('a', 'apple_music'),
      observe({ status: 0, stdout: link('abc'), ms: 900 })
    );
    const b = scoreCase(
      linkCase('b'),
      observe({ status: 0, stdout: link('abc'), ms: 800 })
    );
    expect(a).toMatchObject({ outcome: 'correct', crossProvider: true });
    expect(b.outcome).toBe('correct');
  });

  it('flags a second link for a recording that already has one as a duplicate', () => {
    const r = scoreCase(
      linkCase('c'),
      observe({ status: 0, stdout: link('xyz'), ms: 1 })
    );
    expect(r.outcome).toBe('duplicate');
  });

  it('flags a new link made for a release that already has a claimed page', () => {
    const c = {
      id: 'p',
      input: 'x',
      expect: {
        ...linkCase('p').expect,
        code: '',
        pageUrl: 'https://jov.ie/tim/never-say-a-word',
      },
    };
    const made = observe({
      status: 0,
      stdout: link('unk', {
        status: 'created',
        pageUrl: 'https://jov.ie/l/unk',
      }),
      ms: 1,
    });
    const canonical = observe({
      status: 0,
      stdout: link('', { pageUrl: 'https://jov.ie/tim/never-say-a-word' }),
      ms: 1,
    });
    expect(scoreCase(c, made).outcome).toBe('duplicate');
    expect(scoreCase(c, canonical).outcome).toBe('correct');
  });

  it('flags the wrong recording', () => {
    const r = scoreCase(
      linkCase('d'),
      observe({
        status: 0,
        stdout: link('abc', { title: 'Together Forever' }),
        ms: 1,
      })
    );
    expect(r.outcome).toBe('wrong_recording');
  });

  it('flags a link written for an input that must be rejected', () => {
    const c = {
      id: 'r',
      input: 'x',
      expect: { kind: 'reject', exit: 11, error: 'UNSUPPORTED_INPUT' },
    };
    expect(
      scoreCase(c, observe({ status: 0, stdout: link('abc'), ms: 1 })).outcome
    ).toBe('wrong_recording');
    expect(
      scoreCase(
        c,
        observe({
          status: 11,
          stdout: '{"error":{"apiCode":"UNSUPPORTED_INPUT"}}',
          ms: 1,
        })
      ).outcome
    ).toBe('correct');
  });

  it('wants a choice for an ambiguous name', () => {
    const c = { id: 'n', input: 'x', expect: { kind: 'choice' } };
    expect(
      scoreCase(
        c,
        observe({
          status: 3,
          stdout:
            '{"status":"needs_choice","candidates":[{"name":"Song","artist":"Artist","url":"https://www.deezer.com/track/123"}]}',
          ms: 1,
        })
      ).outcome
    ).toBe('correct');
  });

  it('counts rate limits as inconclusive and unknown exits as unreliable', () => {
    const c = linkCase('e');
    expect(
      scoreCase(c, observe({ status: 10, stdout: '', ms: 1 })).outcome
    ).toBe('inconclusive');
    expect(
      scoreCase(c, observe({ status: 99, stdout: '', ms: 1 }))
    ).toMatchObject({
      outcome: 'wrong',
      reliable: false,
    });
    expect(
      scoreCase(c, observe({ status: 16, stdout: '', ms: 1 })).reliable
    ).toBe(false);
  });
});

describe('metrics, judge and ratchet', () => {
  const results = [
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `ok${i}`,
      outcome: 'correct',
      reliable: true,
      status: 'existing',
      ms: 1000 + i * 100,
      ...(i < 2 ? { crossProvider: i === 0 } : {}),
    })),
    {
      id: 'dup',
      outcome: 'duplicate',
      reliable: true,
      status: 'created',
      ms: 6000,
    },
    { id: 'rl', outcome: 'inconclusive', ms: 50 },
  ];
  const m = metrics(results);
  const gate = (thresholds: Record<string, number>) => ({
    min_conclusive_cases: 8,
    max_inconclusive_share: 0.2,
    thresholds,
    ratchet: {
      margin: {
        accuracy: 0.02,
        duplicate_rate: 0.01,
        p95_existing_ms_factor: 1.25,
      },
    },
  });

  it('computes shares over conclusive calls only', () => {
    expect(m).toMatchObject({
      conclusive: 9,
      inconclusive: 1,
      cross_provider: 0.5,
      wrong_recording_rate: 0,
    });
    expect(m.duplicate_rate).toBeCloseTo(1 / 9);
    expect(m.p95_existing_ms).toBe(1700);
    expect(percentile([], 95)).toBeNull();
  });

  it('applies every threshold by its suffix', () => {
    expect(
      judge(gate({ accuracy_min: 0.8, wrong_recording_rate_max: 0.1 }), m)
        .verdict
    ).toBe('pass');
    const fail = judge(
      gate({ accuracy_min: 0.95, bad_call_rate_max: 0.01 }),
      m
    );
    expect(fail.verdict).toBe('fail');
    expect(fail.failures).toHaveLength(2);
  });

  it('makes the ship call binary: only a pass is acceptable', () => {
    expect(acceptable({ verdict: 'pass', failures: [] })).toBe(true);
    expect(acceptable({ verdict: 'fail', failures: ['x'] })).toBe(false);
    expect(acceptable({ verdict: 'inconclusive', failures: ['x'] })).toBe(
      false
    );
  });

  it('eval: the bare minimum ships even when far from the quality bar', () => {
    // 8 of 9 correct, half the cross-provider checks found: rough, but enough
    // to put in front of users and learn from. Shippable at the release bar,
    // not yet at the certify bar.
    const bareMinimum = gate({
      accuracy_min: 0.85,
      cross_provider_min: 0.4,
      wrong_recording_rate_max: 0.1,
    });
    const qualityBar = gate({ accuracy_min: 0.99, cross_provider_min: 0.9 });
    expect(acceptable(judge(bareMinimum, m))).toBe(true);
    expect(acceptable(judge(qualityBar, m))).toBe(false);
  });

  it('is inconclusive when too few calls answered', () => {
    expect(judge({ ...gate({}), min_conclusive_cases: 10 }, m).verdict).toBe(
      'inconclusive'
    );
  });

  it('only ever tightens', () => {
    const loose = ratchet(
      gate({
        accuracy_min: 0.5,
        duplicate_rate_max: 0.5,
        p95_existing_ms_max: 9000,
      }),
      m
    );
    expect(loose).toEqual({
      accuracy_min: 0.869,
      duplicate_rate_max: 0.121,
      p95_existing_ms_max: 2125,
    });
    const strict = {
      accuracy_min: 0.99,
      duplicate_rate_max: 0,
      p95_existing_ms_max: 1000,
    };
    expect(ratchet(gate(strict), m)).toEqual(strict);
  });
});

describe('canon/release-loop.json', () => {
  const loop = JSON.parse(readFileSync(LOOP_PATH, 'utf8'));

  it('names a corpus and valid thresholds for every gate', () => {
    for (const gate of Object.values<any>(loop.gates)) {
      expect(gate.corpus).toBeTruthy();
      for (const key of Object.keys(gate.thresholds))
        expect(key).toMatch(/_(min|max)$/);
    }
  });

  it('gives every capability one binary acceptable-to-ship gate that ratchets', () => {
    const policy = loop.acceptable_gate;
    expect(policy.verdict).toEqual(['acceptable', 'not_acceptable']);
    expect(policy.ship_on_pass).toBe(true);
    const capabilities = Object.entries<string>(policy.capabilities);
    expect(capabilities.length).toBeGreaterThan(0);
    for (const [capability, gateId] of capabilities) {
      const gate = loop.gates[gateId];
      expect(gate, `${capability} names a missing gate`).toBeTruthy();
      expect(gate.stage).toBe(policy.gate_stage);
      expect(gate.slice).toBe(capability);
      expect(Object.keys(gate.thresholds).length).toBeGreaterThan(0);
      expect(gate.ratchet.next).toBeTruthy();
      expect(Object.keys(gate.ratchet.margin).length).toBeGreaterThan(0);
    }
    const registered = new Set(capabilities.map(([, id]) => id));
    for (const [id, gate] of Object.entries<any>(loop.gates)) {
      if (gate.stage === policy.gate_stage)
        expect(registered.has(id), `${id} is not registered`).toBe(true);
    }
  });

  it('keeps the certify gate at least as strict as the release gate', () => {
    const release = loop.gates['cli-smart-link-release@1'].thresholds;
    const certify = loop.gates['cli-smart-link-certify@1'].thresholds;
    for (const key of [
      'reliability_min',
      'accuracy_min',
      'cross_provider_min',
    ]) {
      expect(certify[key]).toBeGreaterThanOrEqual(release[key]);
    }
    expect(certify.p95_existing_ms_max).toBeLessThanOrEqual(
      release.p95_existing_ms_max
    );
  });
});

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

import { createCassetteStore, type DspCassette } from './cassette';
import { cassetteKey } from './cassette-key';
import { installDeterminism } from './determinism';
import {
  DspReplayMissError,
  DspReplayTimeoutError,
  installDspReplay,
  probeNetworkGuard,
} from './fetch-shim';
import { DspNetworkBlockedError, installNetworkGuard } from './network-guard';
import { ReplayTracker } from './tracker';

// Fixture identity, never dialed: installDspReplay owns globalThis.fetch and a
// miss throws DspReplayMissError, so these host names are data, not transport.
const APPLE = 'https://itunes.apple.com';
const url = `${APPLE}/lookup?isrc=USRC17607839&country=us&entity=song`;
const unknownUrl = `${APPLE}/lookup?isrc=OTHER`;

function cassette(): DspCassette {
  return {
    schema: 'dsp-cassette/1',
    key: cassetteKey({ url }),
    request: { method: 'GET', url },
    response: {
      status: 200,
      headers: { 'content-type': 'application/json' },
      body_encoding: 'json',
      body: { resultCount: 1, results: [{ trackId: 42 }] },
    },
    meta: { provider: 'apple', probe_source: 'synthetic' },
  };
}

function environment(
  extra: Partial<Parameters<typeof installDspReplay>[0]> = {}
) {
  const clock = installDeterminism({ seed: 'shim' });
  const tracker = new ReplayTracker({ clock });
  const replay = installDspReplay({
    cassettes: createCassetteStore([cassette()]),
    clock,
    tracker,
    ...extra,
  });
  return { clock, tracker, replay };
}

describe('replay fetch shim', () => {
  it('serves a cassette and records the call', async () => {
    const { clock, tracker, replay } = environment();
    try {
      const response = await fetch(url);
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ resultCount: 1 });
      expect(tracker.callCount).toBe(1);
      expect(tracker.calls[0]?.provider).toBe('apple');
      expect(clock.now()).toBeGreaterThan(clock.startMs);
    } finally {
      replay.restore();
      clock.restore();
    }
  });

  it('fails closed on an unmocked request instead of reaching the network', async () => {
    const { clock, replay } = environment();
    try {
      await expect(fetch(unknownUrl)).rejects.toBeInstanceOf(
        DspReplayMissError
      );
      expect(replay.misses).toHaveLength(1);
      expect(replay.misses[0]?.provider).toBe('apple');
    } finally {
      replay.restore();
      clock.restore();
    }
  });

  it('refuses any raw socket while installed', () => {
    const { clock, replay } = environment();
    try {
      const require = createRequire(import.meta.url);
      const net = require('node:net') as typeof import('node:net');
      const socket = new net.Socket();
      expect(() => socket.connect(9, '127.0.0.1')).toThrow(/Replay is offline/);
      expect(replay.network?.blocked).toBeGreaterThan(0);
    } finally {
      replay.restore();
      clock.restore();
    }
  });

  it('blocks and restores lookup on a previously imported DNS namespace', async () => {
    const dns = await import('node:dns');
    const original = dns.lookup;
    const guard = installNetworkGuard();
    try {
      expect(() => dns.lookup('127.0.0.1', () => {})).toThrow(
        DspNetworkBlockedError
      );
      expect(guard.blocked).toBe(1);
    } finally {
      guard.restore();
    }
    expect(dns.lookup).toBe(original);
  });

  it('passes the zero-network probe', async () => {
    const { clock, replay } = environment();
    try {
      const probe = await probeNetworkGuard(replay);
      expect(probe.failures).toEqual([]);
      expect(probe.ok).toBe(true);
      expect(probe.surfaces.length).toBeGreaterThan(0);
    } finally {
      replay.restore();
      clock.restore();
    }
  });

  it('simulates an outage from a healthy cassette, never by recording it', async () => {
    const { clock, tracker, replay } = environment({
      mutations: [{ provider: 'apple', failure: '429' }],
    });
    try {
      const response = await fetch(url);
      expect(response.status).toBe(429);
      expect(tracker.callCount).toBe(1);
    } finally {
      replay.restore();
      clock.restore();
    }
  });

  it('simulates a timeout on the virtual clock instead of waiting', async () => {
    const { clock, replay } = environment({
      mutations: [{ provider: 'apple', failure: 'timeout' }],
    });
    try {
      const before = clock.now();
      await expect(fetch(url)).rejects.toBeInstanceOf(DspReplayTimeoutError);
      // The wait is paid in virtual time, bounded by the simulated deadline.
      const spent = clock.now() - before;
      expect(spent).toBeGreaterThan(0);
      expect(spent).toBeLessThan(60_000);
    } finally {
      replay.restore();
      clock.restore();
    }
  });

  it('restores the real fetch on teardown', async () => {
    const before = globalThis.fetch;
    const { clock, replay } = environment();
    expect(globalThis.fetch).not.toBe(before);
    replay.restore();
    clock.restore();
    expect(globalThis.fetch).toBe(before);
  });
});

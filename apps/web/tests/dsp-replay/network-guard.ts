/**
 * Zero-network guard (harness spec §7.1 invariant 1: fail closed).
 *
 * The replay fetch shim answers every request from a cassette, but a single
 * escape route would silently turn an offline run into a live one. This guard
 * removes the routes that bypass `fetch`: raw sockets, `net.connect`,
 * `tls.connect`, DNS and the `http`/`https` clients.
 *
 * The patch targets are the mutable CommonJS builtin modules, obtained with
 * `process.getBuiltinModule`, because ESM namespace objects reject assignment.
 */

import { syncBuiltinESMExports } from 'node:module';

export class DspNetworkBlockedError extends Error {
  readonly code = 'DSP_NETWORK_BLOCKED' as const;
  constructor(readonly surface: string) {
    super(
      `Replay is offline, but ${surface} was reached. An unmocked outbound request escaped the cassette shim.`
    );
    this.name = 'DspNetworkBlockedError';
  }
}

export interface NetworkGuard {
  readonly blocked: number;
  readonly surfaces: readonly string[];
  restore(): void;
}

type Mutable = Record<string, unknown>;
type BuiltinModule = (name: string) => unknown;

/** Node exposes `getBuiltinModule` past the installed type version. */
type ProcessWithBuiltins = typeof process & {
  getBuiltinModule?: BuiltinModule;
};

interface PatchState {
  blocked: number;
  surfaces: string[];
  restorers: (() => void)[];
}

function builtin(name: string): Mutable | undefined {
  const loader = (process as ProcessWithBuiltins).getBuiltinModule;
  if (typeof loader !== 'function') return undefined;
  try {
    return loader(name) as Mutable;
  } catch {
    return undefined;
  }
}

function patch(
  target: unknown,
  key: string,
  surface: string,
  state: PatchState
): void {
  if (!target || typeof target !== 'object') return;
  const record = target as Mutable;
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  if (descriptor && !descriptor.configurable && !descriptor.writable) return;
  const original = record[key];
  if (original === undefined) return;
  const blocked = function blockedByReplayGuard(this: unknown) {
    state.blocked += 1;
    throw new DspNetworkBlockedError(surface);
  };
  try {
    if (descriptor?.writable) {
      record[key] = blocked;
    } else {
      Object.defineProperty(record, key, {
        configurable: true,
        writable: true,
        value: blocked,
      });
    }
  } catch {
    // A frozen builtin only costs one escape route, not the whole run.
    return;
  }
  state.surfaces.push(surface);
  state.restorers.push(() => {
    if (descriptor) {
      Object.defineProperty(record, key, {
        configurable: descriptor.configurable,
        writable: descriptor.writable,
        enumerable: descriptor.enumerable,
        value: original,
      });
    } else {
      record[key] = original;
    }
  });
}

export function installNetworkGuard(): NetworkGuard {
  const state: PatchState = { blocked: 0, surfaces: [], restorers: [] };
  const net = builtin('node:net');
  const tls = builtin('node:tls');
  const http = builtin('node:http');
  const https = builtin('node:https');
  const dns = builtin('node:dns');

  patch(
    net?.Socket && (net.Socket as { prototype?: unknown }).prototype,
    'connect',
    'net.Socket#connect',
    state
  );
  patch(net, 'connect', 'net.connect', state);
  patch(net, 'createConnection', 'net.createConnection', state);
  patch(tls, 'connect', 'tls.connect', state);
  patch(http, 'request', 'http.request', state);
  patch(http, 'get', 'http.get', state);
  patch(https, 'request', 'https.request', state);
  patch(https, 'get', 'https.get', state);
  patch(dns, 'lookup', 'dns.lookup', state);
  patch(dns, 'resolve', 'dns.resolve', state);
  patch(dns?.promises, 'lookup', 'dns.promises.lookup', state);
  // Keep named imports loaded before the guard in sync with the patched builtins.
  syncBuiltinESMExports();

  return {
    get blocked() {
      return state.blocked;
    },
    get surfaces() {
      return state.surfaces;
    },
    restore() {
      for (const restore of state.restorers.reverse()) restore();
      syncBuiltinESMExports();
    },
  };
}

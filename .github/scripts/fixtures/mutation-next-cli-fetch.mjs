import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

/**
 * Fake api.github.com for the mutation handoff CLI: no route reaches the
 * network, every call is logged to `callsPath`, and the dispatch POST shape is
 * asserted. `loadRoutes` returns the current route table on every call.
 */
export function fakeFetch(loadRoutes, callsPath) {
  return async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.origin, 'https://api.github.com');
    const path = `${url.pathname.slice(1)}${url.search}`;
    const method =
      options.method ?? (input instanceof Request ? input.method : 'GET');
    const headers = new Headers(
      options.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    assert.equal(headers.get('authorization'), 'Bearer fixture-token');
    if (method === 'POST') {
      const payload = JSON.parse(String(options.body));
      assert.equal(payload.return_run_details, true);
      assert.equal(payload.ref, 'main');
      assert.equal(payload.inputs.mode, 'sweep');
    }
    writeFileSync(callsPath, `${JSON.stringify([method, path])}\n`, {
      flag: 'a',
    });
    // A serialized copy: a route edited after this call cannot leak into it.
    const route = JSON.parse(JSON.stringify(loadRoutes()[path] ?? null));
    assert.ok(route, `Unexpected fake GitHub route ${path}`);
    if (route.error) throw new TypeError(route.error);
    return new Response(
      route.binary
        ? Buffer.from(route.binary, 'base64')
        : JSON.stringify(route.json),
      {
        status: 200,
        headers: {
          'x-ratelimit-limit': '5000',
          'x-ratelimit-remaining': '4900',
          'x-ratelimit-reset': '4102444800',
          'content-type': route.binary ? 'application/zip' : 'application/json',
        },
      }
    );
  };
}

// Child-only preload for the spawned entry-point check.
if (process.env.MUTATION_NEXT_FAKE_FETCH === '1') {
  globalThis.fetch = fakeFetch(
    () => JSON.parse(readFileSync(process.env.FAKE_GH_ROUTES, 'utf8')),
    process.env.FAKE_GH_CALLS
  );
}

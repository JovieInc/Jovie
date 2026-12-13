import type { FetchImplementation } from '../client.js';

export function createFetch(
  body: string,
  status = 200,
  headers: Record<string, string> = {}
) {
  const calls: Array<{ input: string | URL; init?: RequestInit }> = [];
  const fetchImpl: FetchImplementation = async (input, init) => {
    calls.push({ input, init });
    return new Response(body, {
      status,
      headers: { 'Content-Type': 'application/json', ...headers },
    });
  };
  return { calls, fetchImpl };
}

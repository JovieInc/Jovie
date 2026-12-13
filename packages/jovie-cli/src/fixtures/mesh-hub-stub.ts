import type { FetchImplementation } from '../client.js';

type Route = (
  url: URL,
  init: RequestInit
) =>
  | { status: number; body: unknown }
  | Promise<{ status: number; body: unknown }>;
export function server(route: Route) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const fetchImpl: FetchImplementation = async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({
      url: String(input),
      method: String(init.method),
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    const { status, body } = await route(url, init);
    return new Response(
      typeof body === 'string' ? body : JSON.stringify(body),
      { status }
    );
  };
  return { calls, fetchImpl };
}

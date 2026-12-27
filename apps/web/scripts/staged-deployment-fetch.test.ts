import { describe, expect, it, vi } from 'vitest';
import { stagedDeploymentFetch } from './staged-deployment-fetch';

const STAGED = 'https://jovie-abc123-jovie.vercel.app';
const HEADER = 'x-vercel-protection-bypass';

function hops(...responses: Response[]) {
  const seen: { url: string; secret: string | null }[] = [];
  const impl = vi.fn(async (input: unknown, init?: RequestInit) => {
    seen.push({
      url: String(input),
      secret: new Headers(init?.headers).get(HEADER),
    });
    return responses.shift() ?? new Response('ok');
  });
  return { seen, impl: impl as unknown as typeof fetch };
}

const redirect = (location: string) =>
  new Response(null, { status: 307, headers: { location } });

describe('stagedDeploymentFetch', () => {
  it('opens the staged deployment and follows its own redirects', async () => {
    const { seen, impl } = hops(redirect('/b'), new Response('page'));
    const read = stagedDeploymentFetch(STAGED, 'secret', impl);
    const response = await read(`${STAGED}/a`, { redirect: 'follow' });
    expect(await response.text()).toBe('page');
    expect(seen).toEqual([
      { url: `${STAGED}/a`, secret: 'secret' },
      { url: `${STAGED}/b`, secret: 'secret' },
    ]);
  });

  it('never sends the secret to another host', async () => {
    const { seen, impl } = hops(redirect('https://jov.ie/start'));
    const read = stagedDeploymentFetch(STAGED, 'secret', impl);
    await read(`${STAGED}/claim`);
    expect(seen[1]).toEqual({ url: 'https://jov.ie/start', secret: null });
  });

  it('hands a manual redirect back to the caller', async () => {
    const { seen, impl } = hops(redirect('/claim'));
    const read = stagedDeploymentFetch(STAGED, 'secret', impl);
    const response = await read(`${STAGED}/claim/start`, {
      redirect: 'manual',
    });
    expect(response.status).toBe(307);
    expect(seen).toHaveLength(1);
  });

  it('stops a redirect loop', async () => {
    const { impl } = hops(...Array.from({ length: 9 }, () => redirect('/a')));
    const read = stagedDeploymentFetch(STAGED, 'secret', impl);
    await expect(read(`${STAGED}/a`)).rejects.toThrow('Too many redirects');
  });

  it('leaves every other address on the plain fetch', () => {
    const { impl } = hops();
    for (const base of ['https://jov.ie', 'https://evil.vercel.app']) {
      expect(stagedDeploymentFetch(base, 'secret', impl)).toBe(impl);
    }
    expect(stagedDeploymentFetch(STAGED, undefined, impl)).toBe(impl);
  });
});

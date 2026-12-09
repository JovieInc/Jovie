import { once } from 'node:events';
import { createServer, get } from 'node:http';
import { expect, it } from 'vitest';

it('blocks native fetch and Node HTTP before contacting an external host', async () => {
  const url = 'http://provider.test/';
  await expect(fetch(url)).rejects.toMatchObject({
    cause: {
      message: expect.stringContaining(
        'Console test blocked a connection to provider.test'
      ),
    },
  });
  expect(() => get(url)).toThrow('Stub the provider transport');
});

it('allows an HTTP fixture bound to loopback', async () => {
  const server = createServer((_request, response) => response.end('fixture'));
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected an IPv4 fixture server address');
    }
    const response = await fetch(`http://127.0.0.1:${address.port}/`);
    expect(await response.text()).toBe('fixture');
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

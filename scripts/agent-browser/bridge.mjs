import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { connect, createServer } from 'node:net';

export async function bridge(from, to) {
  const server = createServer(socket => {
    const peer = connect(to);
    socket.on('error', () => peer.destroy());
    peer.on('error', () => socket.destroy());
    socket.on('close', () => peer.destroy());
    peer.on('close', () => socket.destroy());
    socket.pipe(peer).pipe(socket);
  });
  server.listen(from);
  await once(server, 'listening');
  return server;
}

if (process.argv[1] === '/bridge.mjs') {
  const [, , port, ...args] = process.argv;
  if (port !== '0')
    await bridge({ host: '127.0.0.1', port: Number(port) }, '/pipes/site');
  if (args[0] === 'serve') {
    await bridge('/pipes/cdp', { host: '127.0.0.1', port: 9222 });
  }
  const child = spawn('/blood', args, { stdio: 'inherit' });
  child.on('exit', code => process.exit(code ?? 1));
}

import { BlockList, isIP, Socket } from 'node:net';

export function denyExternalConnections() {
  const loopback = new BlockList();
  loopback.addSubnet('127.0.0.0', 8, 'ipv4');
  loopback.addAddress('::1', 'ipv6');

  const connect = Socket.prototype.connect;

  // Intercept before DNS or a TCP connection. HTTP(S), fetch and Node SDK
  // transports all reach this entry point. Unix sockets remain available.
  Socket.prototype.connect = function (this: Socket, ...args: unknown[]) {
    // Node's net.createConnection passes its normalized options/callback tuple.
    const first = Array.isArray(args[0]) ? args[0][0] : args[0];
    const options: { host?: string | undefined; path?: string; port?: number } =
      typeof first === 'object' && first !== null
        ? (first as { host?: string; path?: string; port?: number })
        : typeof first === 'string' && Number.isNaN(Number(first))
          ? { path: first }
          : { host: typeof args[1] === 'string' ? args[1] : undefined };

    if (!options.path || options.port !== undefined) {
      const host = options.host ?? 'localhost';
      const family = isIP(host);
      if (
        family === 0 ||
        !loopback.check(host, family === 4 ? 'ipv4' : 'ipv6')
      ) {
        throw new Error(
          `Console test blocked a connection to ${host}. Stub the provider transport or use a fixture on 127.0.0.1 or ::1.`
        );
      }
    }

    return Reflect.apply(connect, this, args);
  };

  return () => {
    Socket.prototype.connect = connect;
  };
}

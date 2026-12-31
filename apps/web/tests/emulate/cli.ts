import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { type EmulateService, startEmulators } from './kit';

function parseService(value: string): EmulateService {
  switch (value) {
    case 'stripe':
    case 'resend':
    case 'google':
    case 'apple':
    case 'slack':
    case 'ai':
      return value;
    default:
      throw new Error('Unsupported emulator: ' + value);
  }
}

export async function main(args: string[]) {
  if (args[0] !== '--services' || !args[1] || args[2] !== '--' || !args[3]) {
    throw new Error(
      'Usage: node scripts/emulate.mjs --services stripe,resend -- <command> [args...]'
    );
  }
  const kit = await startEmulators({
    services: args[1].split(',').map(parseService),
    appUrl:
      process.env.APP_URL ??
      process.env.NEXT_PUBLIC_APP_URL ??
      'http://127.0.0.1:' + (process.env.PORT ?? '3000'),
  });
  try {
    const child = spawn(args[3], args.slice(4), {
      stdio: 'inherit',
      env: { ...process.env, ...kit.env },
    });
    for (const signal of ['SIGINT', 'SIGTERM'] as const)
      process.once(signal, () => child.kill(signal));
    const [code, signal] = await once(child, 'exit');
    process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 143);
  } finally {
    await kit.close();
  }
}

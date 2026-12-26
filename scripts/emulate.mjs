import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (args[0] !== '--services' || !args[1] || args[2] !== '--' || !args[3]) {
  throw new Error(
    'Usage: node scripts/emulate.mjs --services stripe,resend -- <command> [args...]'
  );
}
process.env.TSX_TSCONFIG_PATH = fileURLToPath(
  new URL('../apps/web/tsconfig.json', import.meta.url)
);
await import('tsx');
const { startEmulators } = await import('../apps/web/tests/emulate/kit.ts');
const kit = await startEmulators({
  services: args[1].split(','),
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
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => child.kill(signal));
  const [code, signal] = await once(child, 'exit');
  process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 143);
} finally {
  await kit.close();
}

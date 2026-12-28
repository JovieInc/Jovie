import { fileURLToPath } from 'node:url';

process.env.TSX_TSCONFIG_PATH = fileURLToPath(
  new URL('../apps/web/tsconfig.json', import.meta.url)
);
await import('tsx');
const cli = new URL('../apps/web/tests/emulate/cli.ts', import.meta.url);
const { main } = await import(cli.href);
await main(process.argv.slice(2));

import { fileURLToPath } from 'node:url';
import { createVitest } from 'vitest/node';

const filters = process.argv.slice(2);
if (!filters.length) throw new Error('Pass web test file paths or filters');
process.chdir(fileURLToPath(new URL('../apps/web/', import.meta.url)));
const ctx = await createVitest('test', {
  config: 'vitest.config.fast.mts',
  watch: false,
  pool: 'forks',
  isolate: true,
  maxWorkers: 1,
  reporters: ['default'],
});
try {
  for (const project of ctx.projects) {
    project.config.execArgv = ['--expose-gc'];
    project.config.setupFiles.push(
      fileURLToPath(new URL('./lib/vitest-heap-probe.mjs', import.meta.url))
    );
  }
  await ctx.start(filters);
} finally {
  await ctx.close();
}

/** Which checker typecheck lanes run: `native` (default) or `typescript` (TS 6 rollback). */
export const COMPILER_ENV = 'JOVIE_TYPECHECK_COMPILER';

/** @param {NodeJS.ProcessEnv} [env] */
export function selectedCompiler(env = process.env) {
  const value = (env[COMPILER_ENV] ?? '').trim();
  if (value === '' || value === 'native') return 'native';
  if (value === 'typescript') return 'typescript';
  throw new Error(
    `${COMPILER_ENV}=${value} is not supported; use "typescript" or "native".`
  );
}

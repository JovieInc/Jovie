/**
 * Pure helpers for cached Playwright system .deb installs (Chromium + WebKit).
 */
export function shouldSaveSystemDebsCache({
  cacheMode,
  runnerEnv,
  cacheHit,
  fetched,
}) {
  return (
    cacheHit !== 'true' &&
    fetched === 'true' &&
    cacheMode === 'true' &&
    runnerEnv === 'github-hosted'
  );
}

/** True when cached debs installed cleanly and deps are satisfied. */
export function cachedDebsSatisfied({ debCount, dryRunOk }) {
  return debCount > 0 && dryRunOk;
}

/**
 * After a failed cached install, callers must fall back to apt mirrors and must
 * not skip browser install (missing libraries must fail the job).
 */
export function mustFallbackToMirrorAfterCorruptCache({
  debCount,
  dpkgOk,
  dryRunOk,
}) {
  return debCount > 0 && (!dpkgOk || !dryRunOk);
}

/**
 * Retry a rejected abbreviated commit lookup using GitHub commit search.
 * @param {{repository: string, github: import('./validation-sync.mjs').GithubGet}} input
 * @param {string} buildId
 * @param {{status?: number}} error
 */
export async function recoverProductionBuildCommit(
  { repository, github },
  buildId,
  error
) {
  if (buildId.length === 40 || ![404, 422].includes(error?.status)) throw error;
  // The commit endpoint can reject a served abbreviation that GitHub commit
  // search still resolves. Require one complete repository match.
  const query = encodeURIComponent(`hash:${buildId} repo:${repository}`);
  const { body } = await github(`search/commits?q=${query}&per_page=2`);
  if (
    body?.incomplete_results !== false ||
    body.total_count !== 1 ||
    body.items?.length !== 1
  )
    return { body: null, link: '' };
  return { body: body.items[0], link: '' };
}

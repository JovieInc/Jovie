/** GitHub REST/GraphQL stubs for cross-family lane admission in merge-queue-backend tests. */
export function crossFamilyRestPayload(args, comments, reviews) {
  if (args[0] !== 'api' || typeof args[1] !== 'string') return undefined;
  if (args[1].includes('/issues/') && args[1].includes('/comments'))
    return comments;
  if (args[1].includes('/pulls/') && args[1].includes('/reviews'))
    return reviews;
  return undefined;
}

export function crossFamilyGraphqlReviewThreads(args, threads) {
  const query = args.join('\n');
  if (!query.includes('reviewThreads')) return null;
  return {
    repository: {
      pullRequest: { reviewThreads: { nodes: threads } },
    },
  };
}

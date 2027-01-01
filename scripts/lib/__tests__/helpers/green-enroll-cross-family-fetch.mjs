import { stackApi } from './github-stack-api-fake.mjs';

/** Empty REST stubs for inline enroll cross-family reads (api-client paginate). */
function stubCrossFamilyGithubFetch(
  previousFetch,
  issueComments = [],
  pullReviews = []
) {
  return async (input, init) => {
    const url = String(input ?? '');
    if (
      url.includes('api.github.com') &&
      url.includes('/issues/') &&
      url.includes('/comments')
    )
      return Response.json(issueComments, { status: 200 });
    if (
      url.includes('api.github.com') &&
      url.includes('/pulls/') &&
      url.includes('/reviews')
    )
      return Response.json(pullReviews, { status: 200 });
    if (previousFetch) return previousFetch(input, init);
    return new Response(null, { status: 204 });
  };
}

/** @param {{ stackNumber?: number, stack: object, previousFetch: typeof fetch, issueComments?: object[], pullReviews?: object[] }} opts */
export function greenEnrollFetchForFixture({
  stackNumber,
  stack,
  previousFetch,
  issueComments = [],
  pullReviews = [],
}) {
  const stub = stubCrossFamilyGithubFetch(
    previousFetch,
    issueComments,
    pullReviews
  );
  const stackFetch = stackNumber ? stackApi(stack) : null;
  if (!stackFetch) return stub;
  return async (input, init) => {
    const url = String(input ?? '');
    if (
      url.includes('api.github.com') &&
      ((url.includes('/issues/') && url.includes('/comments')) ||
        (url.includes('/pulls/') && url.includes('/reviews')))
    )
      return stub(input, init);
    return stackFetch(input, init);
  };
}

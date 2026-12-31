import { stackApi } from './github-stack-api-fake.mjs';

/** Serve agent-PR review reads in the enroll fixture without growing it. */
export function installReviewFetch({
  stackNumber,
  stack,
  issueComments,
  pullReviews,
  failReviewRead,
}) {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const href = String(url);
    if (!href.includes('/comments') && !href.includes('/reviews'))
      return (stackNumber ? stackApi(stack) : previousFetch)(url, init);
    if (failReviewRead) throw new Error('review read unavailable');
    return Response.json(
      href.includes('/reviews') ? pullReviews : issueComments
    );
  };
  return previousFetch;
}

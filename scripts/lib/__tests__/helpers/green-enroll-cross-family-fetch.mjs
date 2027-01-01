import { stackApi } from './github-stack-api-fake.mjs';

/** Empty REST stubs for inline enroll cross-family reads (api-client paginate). */
function stubCrossFamilyGithubFetch(previousFetch) {
  return async (input, init) => {
    const url = String(input ?? '');
    if (
      url.includes('api.github.com') &&
      url.includes('/issues/') &&
      url.includes('/comments')
    )
      return Response.json([], { status: 200 });
    if (
      url.includes('api.github.com') &&
      url.includes('/pulls/') &&
      url.includes('/reviews')
    )
      return Response.json([], { status: 200 });
    if (previousFetch) return previousFetch(input, init);
    return new Response(null, { status: 204 });
  };
}

/** @param {{ stackNumber?: number, stack: object, previousFetch: typeof fetch }} opts */
export function greenEnrollFetchForFixture({ stack, previousFetch }) {
  const stub = stubCrossFamilyGithubFetch(previousFetch);
  const stackFetch = stackApi(stack);
  return async (input, init) => {
    const url = String(input ?? '');
    if (
      url.includes('api.github.com') &&
      ((url.includes('/issues/') && url.includes('/comments')) ||
        (url.includes('/pulls/') && url.includes('/reviews')))
    )
      return stub(input, init);
    if (
      url.includes('api.github.com') &&
      (url.includes('/pulls/') || url.includes('/stacks/'))
    )
      return stackFetch(input, init);
    return stub(input, init);
  };
}

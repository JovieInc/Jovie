import { stackApi } from './github-stack-api-fake.mjs';

function stubCrossFamilyGithubFetch(previousFetch, capy) {
  return async (input, init) => {
    const url = String(input ?? '');
    if (
      url.includes('api.github.com') &&
      url.includes('/issues/') &&
      url.includes('/comments')
    )
      return Response.json(capy?.comments ?? []);
    if (
      url.includes('api.github.com') &&
      url.includes('/pulls/') &&
      url.includes('/reviews')
    )
      return Response.json(capy?.reviews ?? []);
    if (url.includes('api.github.com') && /\/pulls\/\d+\/comments\?/.test(url))
      return Response.json(capy?.inline ?? []);
    if (previousFetch) return previousFetch(input, init);
    return new Response(null, { status: 204 });
  };
}

/** @param {{ stackNumber?: number, stack: object, previousFetch: typeof fetch, capy?: { comments?: object[], reviews?: object[], inline?: object[] } }} opts */
export function greenEnrollFetchForFixture({
  stackNumber,
  stack,
  previousFetch,
  capy,
}) {
  const stub = stubCrossFamilyGithubFetch(previousFetch, capy);
  const stackFetch = stackNumber ? stackApi(stack) : null;
  if (!stackFetch) return stub;
  return async (input, init) => {
    const url = String(input ?? '');
    if (
      url.includes('api.github.com') &&
      ((url.includes('/issues/') && url.includes('/comments')) ||
        (url.includes('/pulls/') &&
          (url.includes('/reviews') || url.includes('/comments'))))
    )
      return stub(input, init);
    return stackFetch(input, init);
  };
}

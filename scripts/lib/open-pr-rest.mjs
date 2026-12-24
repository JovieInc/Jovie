// REST stand-in for the open-PR list when GitHub GraphQL is refused
// (JOV-17968). Used by open-pr-cap.mjs's flat count.
//
// api-budget: github-user-core 12/hr - admit and backstop, only when the GraphQL open-PR read fails: one REST open-PR list (<=3 pages)
export const REST_PAGE_SIZE = 100;
export const REST_MAX_PAGES = 3;

/**
 * The open-PR list over REST, as the connection shape the flat count reads:
 * the stand-in when GitHub GraphQL is refused (JOV-17968, as #29530 did for
 * the claim inventory). A full last page reports hasNextPage, so the count is
 * a lower bound; a failed page throws, so the cap still fails closed.
 * @param {(args: string[]) => { status: number | null, stdout: string, stderr: string }} runGh
 */
export function restOpenPrs(runGh, repository = 'JovieInc/Jovie') {
  const nodes = [];
  for (let page = 1; page <= REST_MAX_PAGES; page += 1) {
    const result = runGh([
      'api',
      '-X',
      'GET',
      `repos/${repository}/pulls`,
      '-f',
      'state=open',
      '-f',
      `per_page=${REST_PAGE_SIZE}`,
      '-f',
      `page=${page}`,
      '--jq',
      '.[] | {number, isDraft: .draft} | tojson',
    ]);
    if (result.status !== 0)
      throw new Error(
        (result.stderr || result.stdout || 'REST open-PR read failed')
          .toString()
          .trim()
          .slice(0, 200)
      );
    const batch = result.stdout
      .split('\n')
      .filter(line => line.trim())
      .map(line => JSON.parse(line));
    nodes.push(...batch);
    if (batch.length < REST_PAGE_SIZE)
      return { nodes, pageInfo: { hasNextPage: false } };
  }
  return { nodes, pageInfo: { hasNextPage: true } };
}

/** The GraphQL open list, else the REST one, else null (fail closed). */
export function withRestFallback(open, restOpen) {
  if (open || !restOpen) return open;
  try {
    return restOpen();
  } catch {
    return null;
  }
}

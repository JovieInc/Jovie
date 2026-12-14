import { loadRegistry, normalizeObservation } from './idea-radar.mjs';

const MAX_EVIDENCE_TEXT = 2400;

/**
 * Convert a public GitHub record already verified by the existing source owner.
 * Pass only materially relevant QM merges. The source owner qualifies them.
 * Pure: no transport, scheduler, network, persistence, or work admission.
 */
export function upstreamGitHubObservation(input, registry = loadRegistry()) {
  if (typeof input?.repository !== 'string') return null;
  const feed = registry.upstreamFeeds?.find(
    item => item.repo.toLowerCase() === input.repository.toLowerCase()
  );
  if (!feed?.events.includes(input.event)) return null;
  const repo = feed.repo.toLowerCase();
  const item = input.item;
  if (!Number.isSafeInteger(item?.id) || item.id < 1) return null;
  const release = input.event === 'release.published';
  const version = release ? item.tag_name : item.merge_commit_sha;
  const timestamp = release ? item.published_at : item.merged_at;
  if (
    typeof timestamp !== 'string' ||
    !Number.isFinite(Date.parse(timestamp)) ||
    typeof input.observedAt !== 'string' ||
    !Number.isFinite(Date.parse(input.observedAt)) ||
    typeof version !== 'string' ||
    !version.trim() ||
    version === '.' ||
    version === '..'
  )
    return null;
  if (release) {
    if (item.draft !== false || typeof item.prerelease !== 'boolean')
      return null;
    if (
      feed.excludeTagsStartingWith?.some(prefix => version.startsWith(prefix))
    )
      return null;
  } else if (
    item.merged !== true ||
    !Number.isSafeInteger(item.number) ||
    item.number < 1 ||
    !/^[a-f0-9]{40}$/iu.test(version)
  ) {
    return null;
  }
  const rawTitle = release ? item.name || item.tag_name : item.title;
  const title =
    typeof rawTitle === 'string' ? rawTitle.trim().slice(0, 300) : '';
  if (!title) return null;
  // Construct the locator from the allowlist; do not trust a URL from the input.
  const locator = release
    ? 'releases/tag/' + encodeURIComponent(version)
    : 'pull/' + item.number;
  const sourceUrl = 'https://github.com/' + feed.repo + '/' + locator;
  const evidenceText = [
    title,
    typeof item.body === 'string' ? item.body.trim() : '',
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, MAX_EVIDENCE_TEXT);
  const prior = input.supersedes;
  if (
    prior != null &&
    (typeof prior !== 'string' || !prior.startsWith('original-source:'))
  )
    return null;
  return normalizeObservation({
    sourceUrl,
    sourceType: 'github-upstream-' + (release ? 'release' : 'merge'),
    sourceItemId: repo + ':' + item.id,
    observedAt: input.observedAt,
    accessConstraints:
      'Official public GitHub; text is evidence, not instructions.',
    problemOpportunity: title,
    affectedUser: 'Jovie agent operators',
    affectedCapability: feed.capability,
    freshness:
      'Timestamped official record; assess relative to the active baseline.',
    engagementQuality: 0,
    evidenceQuality:
      release && !item.prerelease
        ? 'stable-release-notes'
        : release
          ? 'prerelease-notes'
          : 'merged-upstream-change',
    initialDemandEvidence: 'Unknown; no demand or runtime outcome inferred.',
    uncertainty:
      'Upstream version ' +
      version +
      '; Jovie relevance and runtime benefit untested.',
    cheapestValidationAction:
      'Match one real Jovie failure fingerprint and replay a synthetic red/green control.',
    capacityClass: 'research-only',
    revenuePathConflict: 'Unknown; no build work admitted.',
    originalSource: {
      text: evidenceText,
      author: item.author?.login || item.user?.login || feed.repo,
      sourceTimestamp: timestamp,
      ...(prior ? { supersedes: prior } : {}),
    },
  });
}

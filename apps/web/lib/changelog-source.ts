import { access, readFile } from 'node:fs/promises';
import { unstable_cache } from 'next/cache';
import {
  type ChangelogParseResult,
  type ChangelogRelease,
  parseChangelog,
  parseChangelogDocument,
} from './changelog-parser';
import {
  type CustomerChangelogEntry,
  type CustomerChangelogProjection,
  projectCustomerChangelogArchive,
  projectDeveloperChangelog,
} from './customer-changelog';
import { resolveAppPath, resolveMonorepoPath } from './filesystem-paths';

async function resolveChangelogPath(): Promise<string | null> {
  // Deployed functions read the build-time copy in runtime-data/.
  const candidates = [
    resolveAppPath('runtime-data', 'CHANGELOG.md'),
    resolveMonorepoPath('CHANGELOG.md'),
  ];
  for (const candidate of candidates) {
    try {
      await access(/* turbopackIgnore: true */ candidate);
      return candidate;
    } catch {
      // Candidate absent; try the next root.
    }
  }
  return null;
}

async function readChangelogMarkdownDirect(): Promise<string> {
  const changelogPath = await resolveChangelogPath();
  if (!changelogPath) return '';
  try {
    return await readFile(/* turbopackIgnore: true */ changelogPath, 'utf8');
  } catch {
    return '';
  }
}

const getCachedChangelogMarkdown = unstable_cache(
  readChangelogMarkdownDirect,
  // The Data Cache survives deployments. Never bind a new build to the
  // previous release's bytes under a permanent shared key.
  [
    'changelog-markdown',
    process.env.NEXT_PUBLIC_BUILD_SHA ||
      process.env.VERCEL_GIT_COMMIT_SHA ||
      process.env.VERCEL_DEPLOYMENT_ID ||
      'local',
  ],
  { revalidate: false, tags: ['changelog'] }
);

async function getChangelogMarkdown(): Promise<string> {
  try {
    return await getCachedChangelogMarkdown();
  } catch {
    return await readChangelogMarkdownDirect();
  }
}

let memoizedMarkdown: string | null = null;
let memoizedSnapshot: ChangelogParseResult | null = null;
let memoizedArtistArchive: CustomerChangelogProjection | null = null;
let memoizedDeveloperEntries: readonly CustomerChangelogEntry[] | null = null;

function getMemoizedProjections(markdown: string): {
  readonly snapshot: ChangelogParseResult;
  readonly artistArchive: CustomerChangelogProjection;
  readonly developerEntries: readonly CustomerChangelogEntry[];
} {
  if (
    memoizedMarkdown === markdown &&
    memoizedSnapshot &&
    memoizedArtistArchive &&
    memoizedDeveloperEntries
  ) {
    return {
      snapshot: memoizedSnapshot,
      artistArchive: memoizedArtistArchive,
      developerEntries: memoizedDeveloperEntries,
    };
  }
  const snapshot = parseChangelogDocument(markdown);
  const artistArchive = projectCustomerChangelogArchive(
    snapshot.sourceReleases
  );
  const developerEntries = projectDeveloperChangelog(snapshot.sourceReleases);
  memoizedMarkdown = markdown;
  memoizedSnapshot = snapshot;
  memoizedArtistArchive = artistArchive;
  memoizedDeveloperEntries = developerEntries;
  return { snapshot, artistArchive, developerEntries };
}

// Cache source bytes, not policy decisions: safety rules must apply on every read.
export async function getChangelogReleases(): Promise<ChangelogRelease[]> {
  return parseChangelog(await getChangelogMarkdown());
}

/**
 * Read the same cached source bytes with publication metadata. The public
 * release list remains filtered; the metadata lets customer surfaces explain
 * newer empty release slots without treating them as shipped updates.
 */
export async function getChangelogSnapshot(): Promise<ChangelogParseResult> {
  const markdown = await getChangelogMarkdown();
  if (memoizedMarkdown === markdown && memoizedSnapshot) {
    return memoizedSnapshot;
  }
  const snapshot = parseChangelogDocument(markdown);
  memoizedMarkdown = markdown;
  memoizedSnapshot = snapshot;
  memoizedArtistArchive = null;
  memoizedDeveloperEntries = null;
  return snapshot;
}

/**
 * Memoized artist-facing changelog archive for /changelog and its feeds.
 * Parses and projects CHANGELOG.md once per build markdown revision.
 */
export async function getCustomerChangelogArchive(): Promise<CustomerChangelogProjection> {
  return getMemoizedProjections(await getChangelogMarkdown()).artistArchive;
}

/**
 * Memoized developer-facing changelog entries (API, CLI, MCP, agent tools)
 * for /developers and developer documentation.
 */
export async function getDeveloperChangelogEntries(): Promise<
  readonly CustomerChangelogEntry[]
> {
  return getMemoizedProjections(await getChangelogMarkdown()).developerEntries;
}

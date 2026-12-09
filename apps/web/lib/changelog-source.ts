import { existsSync, readFileSync } from 'node:fs';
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

function changelogCandidatePaths(): readonly string[] {
  // Deployed functions read the build-time copy in runtime-data/.
  return [
    resolveAppPath('runtime-data', 'CHANGELOG.md'),
    resolveMonorepoPath('CHANGELOG.md'),
  ];
}

async function resolveChangelogPath(): Promise<string | null> {
  for (const candidate of changelogCandidatePaths()) {
    try {
      await access(/* turbopackIgnore: true */ candidate);
      return candidate;
    } catch {
      // Candidate absent; try the next root.
    }
  }
  return null;
}

function resolveChangelogPathSync(): string | null {
  for (const candidate of changelogCandidatePaths()) {
    if (existsSync(/* turbopackIgnore: true */ candidate)) {
      return candidate;
    }
  }
  return null;
}

const getChangelogMarkdown = unstable_cache(
  async (): Promise<string> => {
    const changelogPath = await resolveChangelogPath();
    if (!changelogPath) return '';
    try {
      return await readFile(/* turbopackIgnore: true */ changelogPath, 'utf8');
    } catch {
      return '';
    }
  },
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

/**
 * Synchronous memoized developer changelog reader for static Server Components
 * such as /developers. Fails closed to an empty list when CHANGELOG.md is absent.
 */
export function getDeveloperChangelogEntriesSync(): readonly CustomerChangelogEntry[] {
  if (memoizedDeveloperEntries) return memoizedDeveloperEntries;
  const changelogPath = resolveChangelogPathSync();
  if (!changelogPath) return [];
  try {
    const markdown = readFileSync(
      /* turbopackIgnore: true */ changelogPath,
      'utf8'
    );
    return getMemoizedProjections(markdown).developerEntries;
  } catch {
    return [];
  }
}

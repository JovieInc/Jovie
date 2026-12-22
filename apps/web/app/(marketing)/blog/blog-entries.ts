import type { BlogPostSummary } from '@/lib/blog/presentation-contracts';
import { resolveAuthor } from '@/lib/blog/resolveAuthor';
import type { ProfileData } from '@/lib/services/profile';
import type { BlogFeedEntry } from './BlogFeed';
import { distinctPostValues } from './distinct-post-values';

type LoadAuthorProfiles = (
  usernames: string[]
) => Promise<Map<string, ProfileData>>;

/**
 * Pair each post with its resolved author. The route owns the profile load;
 * a failed load falls back to frontmatter-only author data.
 */
export async function resolveBlogEntries(
  posts: readonly BlogPostSummary[],
  loadProfiles: LoadAuthorProfiles
): Promise<BlogFeedEntry[]> {
  let profileMap: Map<string, ProfileData> = new Map();
  try {
    profileMap = await loadProfiles(
      distinctPostValues(posts, p => p.authorUsername)
    );
  } catch {
    // Fallback to frontmatter-only author data if profile fetch fails
  }

  return posts.map(post => ({
    post,
    author: resolveAuthor(
      post,
      post.authorUsername
        ? profileMap.get(post.authorUsername.toLowerCase())
        : null
    ),
  }));
}

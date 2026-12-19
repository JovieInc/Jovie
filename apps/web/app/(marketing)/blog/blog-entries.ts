import type { BlogPostSummary } from '@/lib/blog/presentation-contracts';
import { resolveAuthor } from '@/lib/blog/resolveAuthor';
import type { ProfileData } from '@/lib/services/profile';
import type { BlogFeedEntry } from './BlogFeed';

type LoadAuthorProfiles = (
  usernames: string[]
) => Promise<Map<string, ProfileData>>;

/** Distinct non-null values of one post field, in first-seen order. */
function distinct(
  posts: readonly BlogPostSummary[],
  pick: (post: BlogPostSummary) => string | null | undefined
): string[] {
  return [...new Set(posts.map(pick).filter((v): v is string => v != null))];
}

export function blogAuthorUsernames(
  posts: readonly BlogPostSummary[]
): string[] {
  return distinct(posts, p => p.authorUsername);
}

export function blogCategoryNames(posts: readonly BlogPostSummary[]): string[] {
  return distinct(posts, p => p.category);
}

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
    profileMap = await loadProfiles(blogAuthorUsernames(posts));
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

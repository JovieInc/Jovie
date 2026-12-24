/**
 * Distinct non-null values of one post field, in first-seen order. Shared by
 * the blog author and category routes for static params and lookups.
 */
export function distinctPostValues<Post>(
  posts: readonly Post[],
  pick: (post: Post) => string | null | undefined
): string[] {
  return [
    ...new Set(
      posts.map(pick).filter((value): value is string => value != null)
    ),
  ];
}

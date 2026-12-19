import { describe, expect, it, vi } from 'vitest';
import type { BlogPostSummary } from '@/lib/blog/presentation-contracts';
import type { ProfileData } from '@/lib/services/profile';
import {
  blogAuthorUsernames,
  blogCategoryNames,
  resolveBlogEntries,
} from './blog-entries';

function post(overrides: Partial<BlogPostSummary>): BlogPostSummary {
  return {
    slug: 'post',
    title: 'Post',
    author: 'Frontmatter Author',
    authorTitle: 'Founder',
    authorProfile: '/frontmatter',
    ...overrides,
  } as BlogPostSummary;
}

const posts = [
  post({ slug: 'a', authorUsername: 'Tim', category: 'Release Strategy' }),
  post({ slug: 'b', authorUsername: 'tim', category: 'Music Business' }),
  post({ slug: 'c', authorUsername: 'Tim', category: 'Release Strategy' }),
  post({ slug: 'd' }),
];

describe('blog entries', () => {
  it('lists distinct author usernames and categories in first-seen order', () => {
    expect(blogAuthorUsernames(posts)).toEqual(['Tim', 'tim']);
    expect(blogCategoryNames(posts)).toEqual([
      'Release Strategy',
      'Music Business',
    ]);
  });

  it('pairs each post with its profile, matched case-insensitively', async () => {
    const profile = {
      displayName: 'Tim White',
      avatarUrl: '/tim.png',
      usernameNormalized: 'tim',
      isVerified: true,
      bio: 'Founder of Jovie',
    } as ProfileData;
    const loadProfiles = vi.fn(async () => new Map([['tim', profile]]));

    const entries = await resolveBlogEntries(posts, loadProfiles);

    expect(loadProfiles).toHaveBeenCalledWith(['Tim', 'tim']);
    expect(entries.map(e => e.post.slug)).toEqual(['a', 'b', 'c', 'd']);
    expect(entries[0]?.author).toMatchObject({
      name: 'Tim White',
      profileUrl: '/tim',
      isVerified: true,
    });
    expect(entries[3]?.author).toMatchObject({
      name: 'Frontmatter Author',
      profileUrl: '/frontmatter',
      isVerified: false,
    });
  });

  it('falls back to frontmatter authors when the profile load fails', async () => {
    const entries = await resolveBlogEntries(posts, async () => {
      throw new Error('db down');
    });

    expect(entries).toHaveLength(4);
    expect(entries.every(e => e.author.name === 'Frontmatter Author')).toBe(
      true
    );
  });
});

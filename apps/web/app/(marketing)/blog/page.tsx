import { BASE_URL } from '@/constants/app';
import { getBlogPosts } from '@/lib/blog/getBlogPosts';
import { getProfilesByUsernames } from '@/lib/services/profile';
import { BlogFeed } from './BlogFeed';
import { resolveBlogEntries } from './blog-entries';

// Fully static - blog posts are read from filesystem at build time
export const revalidate = false;

export const metadata = {
  title: 'Blog',
  description:
    'Signals, playbooks, and product notes for building lasting momentum with your Jovie profile.',
  alternates: {
    canonical: `${BASE_URL}/blog`,
  },
};

export default async function BlogIndexPage() {
  const entries = await resolveBlogEntries(await getBlogPosts(), usernames =>
    getProfilesByUsernames(usernames)
  );
  return <BlogFeed entries={entries} />;
}

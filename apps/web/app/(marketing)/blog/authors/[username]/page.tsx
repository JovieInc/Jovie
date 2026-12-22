import { notFound } from 'next/navigation';
import { BlogAuthorPage } from '@/components/organisms/BlogAuthorPage';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { getBlogPosts } from '@/lib/blog/getBlogPosts';
import { resolveAuthor } from '@/lib/blog/resolveAuthor';
import {
  buildBreadcrumbSchema,
  buildPersonSchema,
} from '@/lib/constants/schemas';
import {
  defaultOpenGraphImages,
  defaultTwitterImages,
} from '@/lib/seo/default-og-image';
import type { ProfileData } from '@/lib/services/profile';
import { getProfileByUsername } from '@/lib/services/profile';

/** Normalize a relative URL to absolute, or return undefined if empty. */
function toAbsoluteUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  return url.startsWith('http') ? url : `${BASE_URL}${url}`;
}

import { NOT_FOUND_METADATA } from '@/lib/seo/not-found-metadata';
import { BlogAuthorCard } from '../../components/BlogAuthorCard';
import { BlogCard } from '../../components/BlogCard';
import { distinctPostValues } from '../../distinct-post-values';

interface AuthorPageProps {
  readonly params: Promise<{ username: string }>;
}

export const revalidate = false;

export async function generateStaticParams() {
  const posts = await getBlogPosts();
  const usernames = distinctPostValues(posts, p => p.authorUsername);
  return usernames.map(username => ({ username }));
}

export async function generateMetadata({ params }: AuthorPageProps) {
  const { username } = await params;
  const posts = await getBlogPosts();
  const authorPosts = posts.filter(
    p => p.authorUsername?.toLowerCase() === username.toLowerCase()
  );

  if (authorPosts.length === 0) {
    return NOT_FOUND_METADATA;
  }

  let profile: ProfileData | null = null;
  try {
    profile = await getProfileByUsername(username);
  } catch {
    profile = null;
  }

  const authorName = profile?.displayName ?? authorPosts[0].author;

  return {
    title: `${authorName} — Blog`,
    description: `Articles by ${authorName} on the Jovie blog.`,
    alternates: {
      canonical: `${BASE_URL}/blog/authors/${username}`,
    },
    openGraph: {
      title: `${authorName} — Jovie Blog`,
      description: `Articles by ${authorName} on the Jovie blog.`,
      url: `${BASE_URL}/blog/authors/${username}`,
      type: 'profile' as const,
      images: defaultOpenGraphImages(`${authorName} on the Jovie blog`),
    },
    twitter: {
      card: 'summary_large_image' as const,
      images: defaultTwitterImages(),
    },
  };
}

export default async function AuthorPage({
  params,
}: Readonly<AuthorPageProps>) {
  const { username } = await params;
  const posts = await getBlogPosts();
  const authorPosts = posts.filter(
    p => p.authorUsername?.toLowerCase() === username.toLowerCase()
  );

  if (authorPosts.length === 0) {
    notFound();
  }

  let profile: ProfileData | null = null;
  try {
    profile = await getProfileByUsername(username);
  } catch {
    profile = null;
  }

  const author = resolveAuthor(authorPosts[0], profile);

  // Normalize profile URL to absolute
  const absoluteProfileUrl = toAbsoluteUrl(author.profileUrl);

  // Build schemas
  const personSchema = buildPersonSchema({
    name: author.name,
    url: `${BASE_URL}/blog/authors/${username}`,
    image: author.avatarUrl ?? undefined,
    description: author.bio,
    sameAs: absoluteProfileUrl ? [absoluteProfileUrl] : [],
  });

  const breadcrumbSchema = buildBreadcrumbSchema([
    { name: APP_NAME, url: BASE_URL },
    { name: 'Blog', url: `${BASE_URL}/blog` },
    { name: author.name, url: `${BASE_URL}/blog/authors/${username}` },
  ]);

  return (
    <>
      <script type='application/ld+json'>{personSchema}</script>
      <script type='application/ld+json'>{breadcrumbSchema}</script>

      <BlogAuthorPage
        articleCount={authorPosts.length}
        authorHero={<BlogAuthorCard author={author} variant='hero' />}
        articleCards={authorPosts.map(post => (
          <BlogCard key={post.slug} post={post} author={author} />
        ))}
      />
    </>
  );
}

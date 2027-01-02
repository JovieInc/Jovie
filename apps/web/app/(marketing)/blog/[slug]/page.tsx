import { notFound } from 'next/navigation';
import { EditorialRetargeting } from '@/components/features/tracking/EditorialRetargeting';
import { MarketingArtistClose } from '@/components/marketing/MarketingFeatureLayouts';
import { BlogPostPage } from '@/components/organisms/BlogPostPage';
import { BASE_URL } from '@/constants/app';
import { INVESTOR_ANSWER_REUSE_PACK } from '@/data/investorAnswerReuseCopy';
import { blogTrail } from '@/data/marketing/routeSeo';
import {
  getBlogPost,
  getBlogPostSlugs,
  getRelatedPosts,
  isBlogPostIndexable,
  isBlogPostUnavailableError,
} from '@/lib/blog/getBlogPosts';
import { resolveAuthor } from '@/lib/blog/resolveAuthor';
import {
  buildArticleSchema,
  buildBreadcrumbSchema,
} from '@/lib/constants/schemas';
import { env } from '@/lib/env-server';
import { buildEditorialRetargetingRegistry } from '@/lib/retargeting/editorial';
import { NOT_FOUND_METADATA } from '@/lib/seo/not-found-metadata';
import type { ProfileData } from '@/lib/services/profile';
import {
  getProfileByUsername,
  getProfilesByUsernames,
} from '@/lib/services/profile';
import { distinctPostValues } from '../distinct-post-values';

/** Normalize a relative URL to absolute, or return undefined if empty. */
function toAbsoluteUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  return url.startsWith('http') ? url : `${BASE_URL}${url}`;
}

interface BlogPostPageProps {
  readonly params: Promise<{ slug: string }>;
}

// Fully static - blog posts are pre-generated at build time
export const revalidate = false;
export const dynamicParams = false;

// JOV-6289: consented retargeting is limited to explicitly approved public
// answer-article canonical paths. Every other blog post resolves to nothing.
const EDITORIAL_RETARGETING_ENTRIES = buildEditorialRetargetingRegistry(
  INVESTOR_ANSWER_REUSE_PACK
);

export async function generateStaticParams() {
  const slugs = await getBlogPostSlugs();
  return slugs.map(slug => ({ slug }));
}

export async function generateMetadata({ params }: BlogPostPageProps) {
  const { slug } = await params;

  try {
    const post = await getBlogPost(slug);

    return {
      title: post.title,
      description: post.excerpt,
      alternates: {
        canonical: `${BASE_URL}/blog/${post.slug}`,
      },
      ...(!isBlogPostIndexable(post.slug)
        ? { robots: { index: false, follow: true } }
        : {}),
      openGraph: {
        title: post.title,
        description: post.excerpt,
        url: `${BASE_URL}/blog/${post.slug}`,
        type: 'article' as const,
        publishedTime: post.date,
        modifiedTime: post.updatedDate ?? post.date,
        authors: [post.author],
        section: post.category,
        tags: post.tags,
      },
      twitter: {
        card: 'summary_large_image' as const,
        title: post.title,
        description: post.excerpt,
      },
    };
  } catch (error) {
    if (isBlogPostUnavailableError(error)) return NOT_FOUND_METADATA;
    throw error;
  }
}

export default async function BlogPostRoute({
  params,
}: Readonly<BlogPostPageProps>) {
  const { slug } = await params;

  try {
    const post = await getBlogPost(slug);

    // Resolve author profile
    let profile: ProfileData | null = null;
    if (post.authorUsername) {
      try {
        profile = await getProfileByUsername(post.authorUsername);
      } catch {
        profile = null;
      }
    }
    const author = resolveAuthor(post, profile);

    // Get related posts with author data
    const relatedPosts = await getRelatedPosts(slug, post.category);
    const relatedUsernames = distinctPostValues(
      relatedPosts,
      p => p.authorUsername
    );
    let relatedProfileMap: Map<string, ProfileData> = new Map();
    try {
      relatedProfileMap = await getProfilesByUsernames(relatedUsernames);
    } catch {
      // Fallback to frontmatter-only
    }
    const relatedAuthors = new Map(
      relatedPosts.map(p => [
        p.slug,
        resolveAuthor(
          p,
          p.authorUsername
            ? relatedProfileMap.get(p.authorUsername.toLowerCase())
            : null
        ),
      ])
    );

    // Build schemas
    // Normalize author URL to absolute
    const authorUrl = toAbsoluteUrl(author.profileUrl);

    const articleSchema = buildArticleSchema({
      headline: post.title,
      description: post.excerpt,
      datePublished: post.date,
      dateModified: post.updatedDate ?? post.date,
      authorName: post.author,
      authorUrl,
      authorImageUrl: author.avatarUrl ?? undefined,
      url: `${BASE_URL}/blog/${post.slug}`,
      keywords: post.tags,
      wordCount: post.wordCount,
    });

    const breadcrumbSchema = buildBreadcrumbSchema(
      blogTrail(post.title, `${BASE_URL}/blog/${post.slug}`)
    );

    return (
      <>
        <script type='application/ld+json'>{articleSchema}</script>
        <script type='application/ld+json'>{breadcrumbSchema}</script>
        <EditorialRetargeting
          entries={EDITORIAL_RETARGETING_ENTRIES}
          pixelId={env.JOVIE_FACEBOOK_PIXEL_ID}
        />
        <BlogPostPage
          post={post}
          author={author}
          toc={post.toc}
          relatedPosts={relatedPosts}
          relatedAuthors={relatedAuthors}
        />
        <MarketingArtistClose />
      </>
    );
  } catch (error) {
    if (isBlogPostUnavailableError(error)) notFound();
    throw error;
  }
}

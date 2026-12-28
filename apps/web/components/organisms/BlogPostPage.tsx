import Link from 'next/link';
import { BlogArticleFrame } from '@/app/(marketing)/blog/components/BlogArticleFrame';
import { BlogAuthorCard } from '@/app/(marketing)/blog/components/BlogAuthorCard';
import { BlogCover } from '@/app/(marketing)/blog/components/BlogCard';
import { BlogRelatedPosts } from '@/app/(marketing)/blog/components/BlogRelatedPosts';
import { BlogTableOfContents } from '@/app/(marketing)/blog/components/BlogTableOfContents';
import { CategoryPill } from '@/app/(marketing)/blog/components/CategoryPill';
import { PublicShareMenu } from '@/components/features/share/PublicShareMenu';
import { MarketingContainer } from '@/components/marketing';
import { MarketingContentProse } from '@/components/marketing/MarketingContentProse';
import { Avatar } from '@/components/molecules/Avatar';
import type { BlogPost, BlogPostSummary } from '@/lib/blog/getBlogPosts';
import type { ResolvedAuthor } from '@/lib/blog/resolveAuthor';
import { buildBlogShareContext } from '@/lib/share/context';
import type { TocEntry } from '@/types/docs';

export interface BlogPostPageProps {
  readonly post: BlogPost;
  readonly author: ResolvedAuthor;
  readonly toc: TocEntry[];
  readonly relatedPosts: BlogPostSummary[];
  readonly relatedAuthors: Map<string, ResolvedAuthor>;
}

function formatDate(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function BlogPostPage({
  post,
  author,
  toc,
  relatedPosts,
  relatedAuthors,
}: BlogPostPageProps) {
  const shareContext = buildBlogShareContext({
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
  });

  // Some posts open on their own excerpt; say it once.
  const opensWithExcerpt = post.html
    .trimStart()
    .startsWith(`<p>${post.excerpt}</p>`);

  return (
    <BlogArticleFrame>
      {/* Header Section */}
      <MarketingContainer width='page' className='pb-10 pt-12 sm:pt-20'>
        <div className='mx-auto max-w-prose-canonical'>
          {/* Back link */}
          <Link
            href='/blog'
            className='inline-flex items-center gap-2 text-sm font-medium text-tertiary-token hover:text-primary-token transition-colors duration-subtle mb-10 group'
          >
            <svg
              className='w-4 h-4 transition-opacity duration-subtle group-hover:opacity-80'
              fill='none'
              viewBox='0 0 24 24'
              stroke='currentColor'
              strokeWidth={2}
              aria-hidden='true'
            >
              <path
                strokeLinecap='round'
                strokeLinejoin='round'
                d='M15 19l-7-7 7-7'
              />
            </svg>
            Blog
          </Link>

          {/* Meta info */}
          <div className='flex flex-wrap items-center gap-3 mb-6'>
            <time
              dateTime={post.date}
              className='text-sm font-medium text-tertiary-token tabular-nums'
            >
              {formatDate(post.date)}
            </time>
            <span className='text-quaternary-token'>·</span>
            <span className='text-sm text-tertiary-token'>
              {post.readingTime} min read
            </span>
            {post.category && (
              <>
                <span className='text-quaternary-token'>·</span>
                <CategoryPill category={post.category} />
              </>
            )}
            <span className='text-quaternary-token'>·</span>
            <PublicShareMenu
              context={shareContext}
              title='Share'
              triggerVariant='text'
            />
          </div>

          {/* Title */}
          <h1
            className='marketing-h1-linear text-primary-token mb-6'
            data-testid='blog-post-page'
          >
            {post.title}
          </h1>

          {/* Excerpt / Lede */}
          {opensWithExcerpt ? null : (
            <p className='marketing-lead-linear text-secondary-token mb-8'>
              {post.excerpt}
            </p>
          )}

          {/* Author section */}
          <div className='flex items-center gap-4'>
            <Avatar
              src={author.avatarUrl}
              name={author.name}
              alt={`${author.name} avatar`}
              size='md'
              verified={author.isVerified}
            />
            <div className='flex flex-col'>
              {author.profileUrl ? (
                <Link
                  href={author.profileUrl}
                  className='font-semibold text-primary-token hover:underline underline-offset-4'
                >
                  {author.name}
                </Link>
              ) : (
                <span className='font-semibold text-primary-token'>
                  {author.name}
                </span>
              )}
              {author.title && (
                <span className='text-sm text-tertiary-token'>
                  {author.title}
                </span>
              )}
            </div>
          </div>
        </div>
      </MarketingContainer>

      {post.image ? (
        <MarketingContainer width='page' className='pb-12 sm:pb-16'>
          <BlogCover
            post={post}
            priority
            sizes='(min-width: 1280px) 1248px, 100vw'
          />
        </MarketingContainer>
      ) : null}

      {/* The text keeps the centre; the contents list lives in the margin. */}
      <MarketingContainer width='page' className='pb-16 sm:pb-24'>
        <div>
          <div className='grid grid-cols-1 gap-x-12 xl:grid-cols-[1fr_minmax(0,var(--ds-prose-max))_1fr]'>
            {/* Main content */}
            <div className='mx-auto w-full min-w-0 max-w-prose-canonical xl:col-start-2'>
              <MarketingContentProse html={post.html} />
            </div>

            {/* TOC Sidebar */}
            <BlogTableOfContents toc={toc} />
          </div>

          {/* Author Card */}
          <div className='mx-auto mt-16 max-w-prose-canonical'>
            <BlogAuthorCard author={author} variant='inline' />
          </div>

          {/* Related Posts */}
          {relatedPosts.length > 0 && (
            <div className='mt-20'>
              <BlogRelatedPosts posts={relatedPosts} authors={relatedAuthors} />
            </div>
          )}
        </div>
      </MarketingContainer>
    </BlogArticleFrame>
  );
}

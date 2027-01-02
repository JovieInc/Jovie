import Image from 'next/image';
import Link from 'next/link';
import { slugifyCategory } from '@/lib/blog/categories';
import type {
  BlogPostSummary,
  ResolvedAuthor,
} from '@/lib/blog/presentation-contracts';
import './blog.css';

export interface BlogCardProps {
  readonly post: BlogPostSummary;
  readonly author: ResolvedAuthor;
  readonly variant?: 'featured' | 'default';
}

/**
 * One film-wide (2.40:1) cover for the feed, related posts and the article.
 * The post's title sits beside it, so the picture never carries words.
 */
export function BlogCover({
  post,
  sizes,
  priority = false,
}: {
  readonly post: Pick<BlogPostSummary, 'image' | 'imageAlt'>;
  readonly sizes: string;
  readonly priority?: boolean;
}) {
  if (!post.image) return null;
  return (
    <div className='blog-cover'>
      <Image
        src={post.image}
        alt={post.imageAlt ?? ''}
        fill
        sizes={sizes}
        preload={priority}
        className='object-cover'
      />
    </div>
  );
}

function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function BlogCard({ post, author, variant = 'default' }: BlogCardProps) {
  const titleId = `blog-card-title-${post.slug}`;

  return (
    <article
      className='row-span-3 grid min-w-0 grid-rows-subgrid gap-y-2'
      data-pen-source='O64tu'
      data-variant={variant}
    >
      <Link
        href={`/blog/${post.slug}`}
        className='group row-span-2 grid grid-rows-subgrid gap-y-4 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-token focus-visible:ring-offset-2'
      >
        {post.image ? (
          <BlogCover
            post={post}
            priority={variant === 'featured'}
            sizes={
              variant === 'featured'
                ? '(min-width: 1280px) 1248px, 100vw'
                : '(min-width: 1024px) 400px, (min-width: 768px) 50vw, 100vw'
            }
          />
        ) : (
          <div aria-hidden className='blog-cover' />
        )}
        <h2
          id={titleId}
          data-wrap='editorial-title'
          className={
            variant === 'featured'
              ? 'text-2xl font-medium leading-tight tracking-tight text-primary-token sm:text-3xl'
              : 'text-xl font-medium leading-snug tracking-tight text-primary-token'
          }
        >
          {post.title}
        </h2>
      </Link>
      <div className='grid content-start gap-y-2 text-sm text-secondary-token'>
        {post.excerpt ? (
          <p className='line-clamp-2 text-pretty text-base leading-relaxed'>
            {post.excerpt}
          </p>
        ) : null}
        <div className='flex items-baseline gap-x-2'>
          {post.category && (
            <>
              <Link
                href={`/blog/category/${slugifyCategory(post.category)}`}
                className='min-w-0 break-words rounded-sm hover:text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-token'
              >
                {post.category}
              </Link>
              <span aria-hidden='true'>·</span>
            </>
          )}
          <time className='shrink-0 whitespace-nowrap' dateTime={post.date}>
            {formatDate(post.date)}
          </time>
        </div>
      </div>
      <span className='sr-only'>By {author.name}</span>
    </article>
  );
}

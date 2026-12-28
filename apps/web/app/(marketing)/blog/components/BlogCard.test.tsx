import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { BlogPostSummary } from '@/lib/blog/presentation-contracts';
import { BlogCard } from './BlogCard';
import { BlogRelatedPosts } from './BlogRelatedPosts';

const author = { name: 'Tim White', avatarUrl: null, isVerified: false };
const post: BlogPostSummary = {
  slug: 'the-suno-playbook-teardown',
  title: 'The $100K Suno Playbook Is Missing the Hard Part',
  date: '2026-07-04',
  author: 'Tim White',
  category: 'Music Business',
  excerpt: 'Distribution is the starting gun.',
  tags: [],
  image: '/images/blog/suno-playbook.webp',
  imageAlt: 'A needle on a spinning pink record.',
  readingTime: 8,
  wordCount: 1600,
};

describe('BlogCard editorial navigation', () => {
  it.each(['default', 'featured'] as const)(
    'preserves the full article and category destinations in the %s variant',
    variant => {
      const { container } = render(
        <BlogCard post={post} author={author} variant={variant} />
      );
      const articleLink = screen.getByRole('link', {
        name: name => name.includes(post.title),
      });
      expect(articleLink).toHaveAttribute('href', `/blog/${post.slug}`);
      expect(
        screen.getByRole('link', { name: 'Music Business' })
      ).toHaveAttribute('href', '/blog/category/music-business');
      expect(container.querySelector('a a')).toBeNull();
      expect(screen.getByRole('heading', { name: post.title })).not.toHaveClass(
        'line-clamp-2'
      );
      expect(container.querySelector('img')).toHaveAttribute(
        'alt',
        post.imageAlt
      );
      expect(container.querySelector('img')?.getAttribute('src')).toContain(
        'suno-playbook.webp'
      );
      expect(container.querySelector('time')).toHaveTextContent('July 4, 2026');
    }
  );

  it('shows one film-wide cover with no words printed on it', () => {
    const { container } = render(<BlogCard post={post} author={author} />);
    const cover = container.querySelector('img')?.parentElement;
    expect(cover).toHaveClass('aspect-[12/5]');
    expect(cover).toHaveTextContent('');
    expect(
      screen.getByRole('link', { name: name => name.includes(post.title) })
    ).toHaveAccessibleName(`${post.imageAlt} ${post.title}`);
  });

  it('keeps a new article navigable without artwork or a category', () => {
    const { container } = render(
      <BlogCard
        post={{
          ...post,
          slug: 'new-article',
          category: undefined,
          image: undefined,
          imageAlt: undefined,
        }}
        author={author}
      />
    );
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: post.title })).toHaveAttribute(
      'href',
      '/blog/new-article'
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('By Tim White')).toBeInTheDocument();
  });

  it('keeps the heading as the only name when an editorial article has no artwork', () => {
    render(<BlogCard post={{ ...post, image: undefined }} author={author} />);
    expect(screen.getByRole('link', { name: post.title })).toHaveAccessibleName(
      post.title
    );
  });

  it('omits related entries without resolved authors and handles an empty feed', () => {
    const { rerender } = render(
      <BlogRelatedPosts posts={[]} authors={new Map()} />
    );
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    rerender(
      <BlogRelatedPosts
        posts={[post, { ...post, slug: 'unresolved-author' }]}
        authors={new Map([[post.slug, author]])}
      />
    );
    expect(
      screen.getAllByRole('link', { name: name => name.includes(post.title) })
    ).toHaveLength(1);
    expect(screen.getByRole('region', { name: 'Related Posts' })).toBeVisible();
  });
});

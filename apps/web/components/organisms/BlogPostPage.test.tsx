import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import BlogPostLoading from '@/app/(marketing)/blog/[slug]/loading';
import type { BlogPost } from '@/lib/blog/getBlogPosts';
import type { ResolvedAuthor } from '@/lib/blog/resolveAuthor';

vi.mock('@/components/features/share/PublicShareMenu', () => ({
  PublicShareMenu: () => <button type='button'>Share</button>,
}));

vi.mock('@/components/molecules/Avatar', () => ({
  Avatar: ({ alt }: { readonly alt: string }) => (
    <span role='img' aria-label={alt} />
  ),
}));

import { BlogPostPage } from './BlogPostPage';

const post: BlogPost = {
  slug: 'release-rhythm',
  title: 'Release rhythm',
  date: '2026-01-15',
  author: 'Jovie',
  category: 'Artist strategy',
  tags: ['release strategy'],
  excerpt: 'A calm operating rhythm for every release.',
  readingTime: 4,
  wordCount: 760,
  html: '<h2 id="ship">Ship with context</h2><p>Keep the next action visible.</p>',
  toc: [{ id: 'ship', title: 'Ship with context', level: 2 }],
};

const author: ResolvedAuthor = {
  name: 'Jovie',
  title: 'Artist operations',
  avatarUrl: null,
  isVerified: true,
};

describe('BlogPostPage', () => {
  it('reserves the article viewport while the post loads', () => {
    render(<BlogPostLoading />);

    expect(screen.getByRole('article')).toHaveClass('min-h-screen');
  });

  it('composes the canonical content-prose body', () => {
    render(
      <BlogPostPage
        post={post}
        author={author}
        toc={post.toc}
        relatedPosts={[]}
        relatedAuthors={new Map()}
      />
    );

    const title = screen.getByRole('heading', {
      level: 1,
      name: 'Release rhythm',
    });
    expect(title).toBeInTheDocument();
    expect(title.closest('article')).toHaveClass('min-h-screen');
    expect(
      screen.getByRole('region', { name: 'Article content' })
    ).toHaveAttribute('data-marketing-section', 'content-prose');
    expect(
      screen.getByRole('heading', { level: 2, name: 'Ship with context' })
    ).toBeInTheDocument();
  });

  it('shows the cover once and says a repeated opening line once', () => {
    const props = {
      author,
      toc: [],
      relatedPosts: [],
      relatedAuthors: new Map<string, ResolvedAuthor>(),
    };
    const { rerender } = render(
      <BlogPostPage
        {...props}
        post={{
          ...post,
          image: '/images/blog/friday-problem.webp',
          imageAlt: 'A DJ booth in blue light.',
          html: `<p>${post.excerpt}</p><p>Next.</p>`,
        }}
      />
    );
    expect(
      screen.getAllByRole('img', { name: 'A DJ booth in blue light.' })
    ).toHaveLength(1);
    expect(screen.getAllByText(post.excerpt)).toHaveLength(1);

    rerender(<BlogPostPage {...props} post={post} />);
    expect(screen.getAllByText(post.excerpt)).toHaveLength(1);
  });
});

const OWN_WIDTH_CAP =
  /max-w-(?:300|315|280|4xl|6xl|linear-content)|--homepage-section-max/;

describe('single container width', () => {
  it.each(['components/organisms/BlogPostPage.tsx'])(
    '%s takes its width from the shared container, not its own cap',
    file => {
      const source = readFileSync(join(process.cwd(), file), 'utf8');
      expect(source).not.toMatch(OWN_WIDTH_CAP);
    }
  );
});

import { notFound } from 'next/navigation';
import { BlogCategoryContent } from '@/components/organisms/BlogCategoryContent';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { getCategoryBySlug } from '@/lib/blog/categories';
import { getBlogPosts, slugifyCategory } from '@/lib/blog/getBlogPosts';
import { buildBreadcrumbSchema } from '@/lib/constants/schemas';
import {
  defaultOpenGraphImages,
  defaultTwitterImages,
} from '@/lib/seo/default-og-image';
import { NOT_FOUND_METADATA } from '@/lib/seo/not-found-metadata';
import { getProfilesByUsernames } from '@/lib/services/profile';
import { resolveBlogEntries } from '../../blog-entries';
import { BlogCard } from '../../components/BlogCard';
import { distinctPostValues } from '../../distinct-post-values';

interface CategoryPageProps {
  readonly params: Promise<{ slug: string }>;
}

export const revalidate = false;

export async function generateStaticParams() {
  const posts = await getBlogPosts();
  const categories = distinctPostValues(posts, p => p.category);
  return categories.map(category => ({
    slug: slugifyCategory(category),
  }));
}

export async function generateMetadata({ params }: CategoryPageProps) {
  const { slug } = await params;
  const posts = await getBlogPosts();
  const allCategories = distinctPostValues(posts, p => p.category);
  const category = getCategoryBySlug(slug, allCategories);

  if (!category) {
    return NOT_FOUND_METADATA;
  }

  return {
    title: `${category.name} | Blog`,
    description: category.description,
    alternates: {
      canonical: `${BASE_URL}/blog/category/${slug}`,
    },
    openGraph: {
      title: `${category.name} | Jovie Blog`,
      description: category.description,
      url: `${BASE_URL}/blog/category/${slug}`,
      images: defaultOpenGraphImages(`${category.name} on the Jovie blog`),
    },
    twitter: {
      card: 'summary_large_image' as const,
      images: defaultTwitterImages(),
    },
  };
}

export default async function CategoryPage({
  params,
}: Readonly<CategoryPageProps>) {
  const { slug } = await params;
  const posts = await getBlogPosts();
  const allCategories = distinctPostValues(posts, p => p.category);
  const category = getCategoryBySlug(slug, allCategories);

  if (!category) {
    notFound();
  }

  const entries = await resolveBlogEntries(
    posts.filter(p => p.category && slugifyCategory(p.category) === slug),
    usernames => getProfilesByUsernames(usernames)
  );

  const breadcrumbSchema = buildBreadcrumbSchema([
    { name: APP_NAME, url: BASE_URL },
    { name: 'Blog', url: `${BASE_URL}/blog` },
    { name: category.name, url: `${BASE_URL}/blog/category/${slug}` },
  ]);

  return (
    <>
      <script type='application/ld+json'>{breadcrumbSchema}</script>

      <BlogCategoryContent category={category} hasPosts={entries.length > 0}>
        {entries.map(({ post, author }) => (
          <BlogCard key={post.slug} post={post} author={author} />
        ))}
      </BlogCategoryContent>
    </>
  );
}

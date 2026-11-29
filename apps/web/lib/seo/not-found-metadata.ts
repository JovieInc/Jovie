import type { Metadata } from 'next';

/**
 * The one 404 head for every public miss. The root `app/not-found.tsx`
 * exports it, and every public route whose `generateMetadata` resolves a
 * missing record (a blog post, a playlist, a smart link, a profile) returns
 * it, so a 404 tab reads the same wherever the miss happened. Nested
 * not-found files cannot export metadata (Next.js), so the miss branch of the
 * page's own `generateMetadata` is where a nested 404 gets its title.
 *
 * Title only. Next emits the single noindex robots meta for the 404 status;
 * an explicit robots meta here would emit two (JOV-12153, see
 * app/[username]/profile-miss/page.tsx).
 *
 * The title is the root default, the brand alone. It is a literal, not
 * `APP_NAME`: route tests often stub `@/constants/app` with only `BASE_URL`
 * (see lib/seo/document-title.ts). `absolute` keeps the root `%s | Jovie`
 * template from doubling it.
 */
export const NOT_FOUND_METADATA: Metadata = {
  title: { absolute: 'Jovie' },
};

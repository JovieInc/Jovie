import { renderPublicNotFoundResponse } from '@/app/[username]/_lib/public-not-found-response';
import { NOT_FOUND_METADATA } from '@/lib/seo/not-found-metadata';

export const metadata = {
  ...NOT_FOUND_METADATA,
  // Clear the root indexing directives and let Next emit noindex for the 404.
  robots: null,
};

// The publication gate sends unknown and withdrawn profiles here. Use
// on-demand prerendering so the renderer can set the 404 before sending HTML.
export function generateStaticParams() {
  return [];
}

export default function ProfileMissPage() {
  return renderPublicNotFoundResponse();
}

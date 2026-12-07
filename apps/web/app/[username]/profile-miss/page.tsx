import { renderPublicNotFoundResponse } from '@/app/[username]/_lib/public-not-found-response';
import { NOT_FOUND_METADATA } from '@/lib/seo/not-found-metadata';

export const metadata = NOT_FOUND_METADATA;

// The publication gate sends unknown and withdrawn profiles here. Use
// on-demand prerendering so the renderer can set the 404 before sending HTML.
export function generateStaticParams() {
  return [];
}

export default function ProfileMissPage() {
  return renderPublicNotFoundResponse();
}

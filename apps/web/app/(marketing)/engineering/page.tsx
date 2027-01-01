import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { EngineeringIndex } from '@/components/marketing/engineering/EngineeringPublication';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import {
  getPublishedEngineeringStories,
  hasPublishedEngineeringStories,
} from '@/lib/engineering-publication';

export const revalidate = false;

export async function generateMetadata(): Promise<Metadata> {
  return {
    ...((await hasPublishedEngineeringStories())
      ? {}
      : { robots: { index: false } }),
    title: 'Engineering',
    description: `Founder-approved engineering stories from ${APP_NAME}.`,
    alternates: {
      canonical: `${BASE_URL}${APP_ROUTES.ENGINEERING}`,
      types: {
        'application/atom+xml': `${BASE_URL}${APP_ROUTES.ENGINEERING}/feed.xml`,
        'application/feed+json': `${BASE_URL}${APP_ROUTES.ENGINEERING}/feed.json`,
      },
    },
  };
}

export default async function EngineeringIndexPage() {
  const stories = await getPublishedEngineeringStories();
  if (stories.length === 0) redirect(APP_ROUTES.CHANGELOG);
  return <EngineeringIndex stories={stories} />;
}

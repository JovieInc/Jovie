import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { SharedViewPage } from '@/components/features/views/SharedViewPage';
import { ViewRenderer } from '@/components/features/views/ViewRenderer';
import { getSharedView } from '@/lib/views/service.server';

// Generate pages on first access. View writes revalidate the concrete path.
export function generateStaticParams() {
  return [];
}

const loadView = cache(getSharedView);

interface SharedViewRouteProps {
  readonly params: Promise<{ token: string }>;
}

export async function generateMetadata({
  params,
}: SharedViewRouteProps): Promise<Metadata> {
  const { token } = await params;
  const view = await loadView(token);
  return {
    title: view ? `${view.title} · Jovie` : 'View not found · Jovie',
    robots: { index: false, follow: false },
  };
}

export default async function SharedViewRoute({
  params,
}: SharedViewRouteProps) {
  const { token } = await params;
  const view = await loadView(token);
  if (!view) notFound();
  return (
    <SharedViewPage
      key={token}
      token={token}
      title={view.title}
      updatedAt={view.updatedAt.toISOString()}
    >
      {view.spec.description ? (
        <p className='text-sm tabular-nums text-secondary-token'>
          {view.spec.description}
        </p>
      ) : null}
      <ViewRenderer spec={view.spec} />
    </SharedViewPage>
  );
}

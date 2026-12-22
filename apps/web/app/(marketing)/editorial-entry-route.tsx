import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  buildMarketingMetadata,
  type MarketingSeoRecord,
} from '@/data/marketing/marketingMetadata';
import { NOT_FOUND_METADATA } from '@/lib/seo/not-found-metadata';

interface EditorialEntry {
  readonly slug: string;
  readonly title: string;
}

interface EditorialEntryRouteProps {
  readonly params: Promise<{ slug: string }>;
}

/**
 * One code path for the `/alternatives/[slug]` and `/compare/[slug]` routes
 * (JOV-17663): static params, metadata from the entry's SEO record, the
 * entry's JSON-LD scripts, and a 404 for unknown slugs. Each route passes its
 * content source and schemas and renders only its own body.
 */
export function editorialEntryRoute<Entry extends EditorialEntry>({
  slugs,
  find,
  seo,
  schemas,
}: Readonly<{
  slugs: () => readonly string[];
  find: (slug: string) => Entry | undefined;
  seo: (entry: Entry) => MarketingSeoRecord;
  schemas: (entry: Entry) => readonly string[];
}>) {
  return {
    async generateStaticParams() {
      return slugs().map(slug => ({ slug }));
    },
    async generateMetadata({
      params,
    }: EditorialEntryRouteProps): Promise<Metadata> {
      const entry = find((await params).slug);
      return entry ? buildMarketingMetadata(seo(entry)) : NOT_FOUND_METADATA;
    },
    page(renderBody: (entry: Entry) => ReactNode) {
      return async function EditorialEntryPage({
        params,
      }: EditorialEntryRouteProps) {
        const entry = find((await params).slug);
        if (!entry) notFound();
        return (
          <>
            {schemas(entry).map(schema => (
              <script key={schema} type='application/ld+json'>
                {schema}
              </script>
            ))}
            {renderBody(entry)}
          </>
        );
      };
    },
  };
}

import type { ComponentPropsWithoutRef } from 'react';

/** Canonical native CTA section boundary. Bodies and behavior remain caller-owned. */
export function MarketingCtaSection({
  sectionVariant,
  ...attributes
}: ComponentPropsWithoutRef<'section'> & { readonly sectionVariant?: string }) {
  const props = sectionVariant
    ? {
        ...attributes,
        'data-testid': 'marketing-section-cta',
        'data-marketing-variant': sectionVariant,
      }
    : attributes;
  return <section {...props} />;
}

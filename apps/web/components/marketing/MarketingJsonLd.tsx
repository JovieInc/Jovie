export interface MarketingJsonLdProps {
  /** Serialized JSON-LD documents, rendered in order. */
  readonly schemas: readonly string[];
}

/** Renders each structured-data document as its own JSON-LD script tag. */
export function MarketingJsonLd({ schemas }: MarketingJsonLdProps) {
  return (
    <>
      {schemas.map(schema => (
        <script key={schema} type='application/ld+json'>
          {schema}
        </script>
      ))}
    </>
  );
}

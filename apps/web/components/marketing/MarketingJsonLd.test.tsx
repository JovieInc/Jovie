import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarketingJsonLd } from './MarketingJsonLd';

describe('MarketingJsonLd', () => {
  it('renders one JSON-LD script per schema, in order', () => {
    const { container } = render(
      <MarketingJsonLd
        schemas={['{"@type":"FAQPage"}', '{"@type":"BreadcrumbList"}']}
      />
    );

    const scripts = [
      ...container.querySelectorAll('script[type="application/ld+json"]'),
    ];
    expect(scripts.map(script => script.textContent)).toEqual([
      '{"@type":"FAQPage"}',
      '{"@type":"BreadcrumbList"}',
    ]);
  });
});

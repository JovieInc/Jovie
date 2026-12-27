import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { API_VERSIONING_POLICY_TITLE } from '@/data/marketing/developerDocsCopy';
import { marketingOgImage } from '@/data/marketingOgCards';
import {
  PUBLIC_ARTIST_API_OPENAPI_URL,
  PUBLIC_ARTIST_API_POLICY_LINK,
  PUBLIC_ARTIST_API_POLICY_URL,
} from '@/lib/api/v1/contract';
import {
  API_VERSIONING_POLICY,
  ARTIST_OPENAPI_DOCUMENT,
} from '@/lib/api/v1/openapi';
import ApiVersioningPage, { metadata } from './page';

describe('ApiVersioningPage', () => {
  it('publishes the canonical lifecycle policy and machine-readable contract links', () => {
    render(<ApiVersioningPage />);
    const column = screen
      .getByRole('heading', { name: 'Versioning' })
      .closest('.max-w-prose-canonical');
    expect(column?.parentElement).toHaveClass('public-container');
    expect(column).not.toHaveClass('mx-auto');

    expect(
      screen.getByRole('heading', {
        name: 'API versioning and deprecation policy',
      })
    ).toBeInTheDocument();
    const lifecycleSection = screen
      .getByRole('heading', { name: 'Deprecation And Sunset Signals' })
      .closest('section');
    expect(lifecycleSection).toHaveTextContent(
      /Version v1 is active and is not deprecated/i
    );
    expect(lifecycleSection).toHaveTextContent(
      /omit Deprecation and Sunset headers/i
    );
    expect(
      screen.getByRole('link', { name: 'OpenAPI 3.1 contract' })
    ).toHaveAttribute('href', PUBLIC_ARTIST_API_OPENAPI_URL);
    expect(screen.getByRole('link', { name: 'API reference' })).toHaveAttribute(
      'href',
      'https://jov.ie/developers#rate-limits'
    );
    expect(PUBLIC_ARTIST_API_POLICY_URL).toBe('https://jov.ie/api-versioning');
  });

  it('keeps active v1 truthful while exposing future lifecycle signals', () => {
    expect(PUBLIC_ARTIST_API_POLICY_LINK).toBe(
      '<https://jov.ie/api-versioning>; rel="deprecation"; type="text/html"'
    );
    expect(API_VERSIONING_POLICY).toEqual(
      ARTIST_OPENAPI_DOCUMENT['x-jovie-versioning']
    );
    expect(API_VERSIONING_POLICY.policyUrl).toBe(PUBLIC_ARTIST_API_POLICY_URL);
    expect(API_VERSIONING_POLICY.activeVersion).toBe('v1');
    expect(API_VERSIONING_POLICY.lifecycle.deprecation.active).toBe(false);
    expect(API_VERSIONING_POLICY.lifecycle.sunset.active).toBe(false);

    for (const operation of Object.values(ARTIST_OPENAPI_DOCUMENT.paths)) {
      for (const response of Object.values(
        operation.get?.responses ?? operation.post!.responses
      )) {
        expect(response.headers?.Deprecation).toBeUndefined();
        expect(response.headers?.Sunset).toBeUndefined();
      }
    }
  });

  it('publishes article metadata at the canonical policy URL', () => {
    expect(metadata.alternates?.canonical).toBe(PUBLIC_ARTIST_API_POLICY_URL);
    expect(metadata.openGraph).toMatchObject({
      title: 'API versioning and deprecation policy | Jovie',
      url: PUBLIC_ARTIST_API_POLICY_URL,
      type: 'article',
      description: metadata.description,
      images: [marketingOgImage('api-versioning')],
    });
    expect(metadata.twitter).toEqual({
      card: 'summary_large_image',
      images: [marketingOgImage('api-versioning').url],
    });
  });

  it('titles the hero, document and share card from one policy title', () => {
    render(<ApiVersioningPage />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: API_VERSIONING_POLICY_TITLE,
      })
    ).toHaveAttribute('id', 'api-versioning-hero-heading');
    expect(metadata.title).toBe(API_VERSIONING_POLICY_TITLE);
    expect(metadata.openGraph?.title).toBe(
      `${API_VERSIONING_POLICY_TITLE} | Jovie`
    );
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { LazyPublicPageShell } from './PublicPageShell.lazy';

describe('LazyPublicPageShell', () => {
  // Load the split chunk first, so a slow transform can't outlast findByText.
  beforeAll(async () => {
    await import('./PublicPageShell');
  }, 30_000);

  it('renders the public frame around its content', async () => {
    render(
      <LazyPublicPageShell canonicalMarketingHeader>
        <p>Missing page</p>
      </LazyPublicPageShell>
    );
    expect(await screen.findByText('Missing page')).toBeInTheDocument();
    expect(screen.getByRole('main')).toContainElement(
      screen.getByText('Missing page')
    );
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
  });

  it('keeps the root 404 from importing the shell into every route', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'app/not-found.tsx'),
      'utf8'
    );
    expect(source).not.toMatch(/site\/PublicPageShell'/);
    expect(source).not.toMatch(/from '@\/components\/marketing'/);
  });
});

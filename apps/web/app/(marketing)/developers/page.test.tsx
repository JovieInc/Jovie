import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { GET as getLlmsTxt } from '@/app/llms.txt/route';
import { APP_ROUTES } from '@/constants/routes';
import { API_VERSIONING_POLICY_TITLE } from '@/data/marketing/developerDocsCopy';
import { marketingOgImage } from '@/data/marketingOgCards';
import DevelopersPage, { metadata } from './page';

vi.mock('next/link', () => ({
  default: ({
    prefetch,
    ...props
  }: ComponentProps<'a'> & { prefetch?: boolean }) => (
    <a data-test-prefetch={String(prefetch)} {...props} />
  ),
}));

const webRoot = process.cwd();

function readWebSource(relativePath: string): string {
  return readFileSync(resolve(webRoot, relativePath), 'utf8');
}

describe('DevelopersPage', () => {
  it('renders the public artist API quickstart and machine-readable resources', async () => {
    render(await DevelopersPage());
    const column = screen
      .getByRole('heading', { name: 'Quickstart' })
      .closest('.max-w-prose-canonical');
    expect(column?.parentElement).toHaveClass('public-container');
    expect(column).not.toHaveClass('mx-auto');

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Jovie API for public profiles',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText('curl -i https://jov.ie/api/v1/tim')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Open the example profile JSON' })
    ).toHaveAttribute('href', 'https://jov.ie/api/v1/tim');
    expect(
      screen.getByRole('link', { name: 'Read the OpenAPI contract' })
    ).toHaveAttribute('href', '/openapi.json');
    expect(screen.getByRole('link', { name: 'llms.txt' })).toHaveAttribute(
      'href',
      '/llms.txt'
    );
    expect(screen.getByRole('link', { name: 'llms-full.txt' })).toHaveAttribute(
      'href',
      '/llms-full.txt'
    );
  });

  it('never loads a file link ahead, because the router drops anything but a page', async () => {
    render(await DevelopersPage());
    const files = screen
      .getAllByRole('link')
      .filter(link =>
        /\/api\/v1|\/openapi\.json$|\.txt$/.test(
          link.getAttribute('href') ?? ''
        )
      );
    expect(files).toHaveLength(8);
    for (const link of files)
      expect(link).toHaveAttribute('data-test-prefetch', 'false');
  });

  it('states the public API boundary without promising writes or credentials', async () => {
    render(await DevelopersPage());

    expect(
      screen.getByText(
        /anonymous GET access to data a creator has made public/i
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(/without an API key, OAuth token, or developer account/i)
    ).toBeInTheDocument();
  });

  it('links the CLI, marketplace listings, and API versioning policy', async () => {
    render(await DevelopersPage());

    expect(
      screen.getByRole('link', { name: /jovie cli and mcp server/i })
    ).toHaveAttribute('href', '/cli');
    expect(
      screen.getByRole('link', { name: 'Marketplace Listings' })
    ).toHaveAttribute('href', '/developers/agents#marketplace-listings');
    expect(
      screen.getByRole('link', {
        name: /api versioning and deprecation policy/i,
      })
    ).toHaveAttribute('href', '/api-versioning');
  });

  it('exposes direct auth, rate limit, hosted MCP, and SDK discovery', async () => {
    render(await DevelopersPage());

    expect(
      screen.getByRole('heading', { name: 'API authentication', level: 3 })
    ).toHaveAttribute('id', 'api-authentication');
    expect(
      screen.getByRole('heading', { name: 'Rate limits', level: 3 })
    ).toHaveAttribute('id', 'rate-limits');
    expect(
      screen.getByText(/RateLimit-Policy: "public-artist";q=100;w=60/)
    ).toHaveTextContent('RateLimit: "public-artist";a=99;w=57');
    expect(screen.getByText('Retry-After')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Jovie Agent Connector' })
    ).toHaveAttribute('href', '/developers/agents');
    expect(
      screen.getByRole('link', { name: 'Jovie JavaScript SDK' })
    ).toHaveAttribute('href', '/cli#javascript-client');
  });

  it('renders an agent quickstart that only names verified public jobs', async () => {
    render(await DevelopersPage());

    expect(
      screen.getByRole('heading', { name: 'Agent quickstart' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Start from the same profile endpoint/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/anonymous and read-only. Owner-only tools/i)
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '/cli' })).toHaveAttribute(
      'href',
      '/cli'
    );
    expect(screen.getByRole('link', { name: '/llms.txt' })).toHaveAttribute(
      'href',
      '/llms.txt'
    );
  });

  it('renders developer-audience changelog updates on /developers instead of /changelog', async () => {
    render(await DevelopersPage());

    expect(
      screen.getByRole('heading', { level: 2, name: 'API and tool updates' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 3,
        name: 'Public tools listed for AI agents',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 3,
        name: 'More profile fields for agent tools',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'product changelog' })
    ).toHaveAttribute('href', '/changelog');
  });
});

describe('developer guide contract vs llms guidance (JOV-6265)', () => {
  it('keeps the developer page and llms.txt guidance on the same read-only boundary', async () => {
    const guidance = await getLlmsTxt().text();

    expect(guidance).toContain(
      'The public profile API and anonymous MCP tools are read-only'
    );
    // The HTML guide must agree with the machine guidance: neither surface
    // may claim a capability the other denies.
    const pageSource = readWebSource('app/(marketing)/developers/page.tsx');
    expect(pageSource).toContain('This API is anonymous');
    expect(pageSource).toContain('and read-only.');
    expect(pageSource).not.toMatch(/public write API|write endpoint/i);
  });

  it('rejects a false write-API claim leaking into agent-facing copy', () => {
    // Deliberate-red fixture: a hypothetical write capability advertised in
    // agent-facing copy must fail every honest-surface check.
    const falseWriteClaim =
      'Jovie offers a public write API: POST /api/v1/{username}/profile updates an artist profile anonymously.';
    const pageSource = readWebSource('app/(marketing)/developers/page.tsx');

    // The fixture itself is shaped like the claim we must never ship.
    expect(falseWriteClaim).toMatch(/public write API|POST \/api\/v1/i);
    expect(pageSource).not.toContain('public write API');
    expect(pageSource).not.toMatch(/POST \/api\/v1/i);
    expect(pageSource).not.toContain(falseWriteClaim);
  });

  it('keeps /cli command documentation aligned with the actual CLI surface', () => {
    const cliSource = [
      '../../packages/jovie-cli/src/cli.ts',
      '../../packages/jovie-cli/src/commands.ts',
    ]
      .map(readWebSource)
      .join('\n');
    const cliPageSource = readWebSource('data/marketing/cliLandingCopy.ts');

    // Every command the CLI landing page documents must exist in the CLI
    // command table. The only write the CLI may expose is profile create.
    for (const [page, path] of [
      ['artist get', "path: ['artist', 'get']"],
      ['artist llms', "path: ['artist', 'llms']"],
      ['api openapi', "path: ['api', 'openapi']"],
      ['docs llms', "path: ['docs', 'llms']"],
      ['profile create', "path: ['profile', 'create']"],
      ['music resolve', "path: ['music', 'resolve']"],
      ['link', "path: ['link', 'create']"],
    ]) {
      expect(cliPageSource, `CLI landing page must document ${page}`).toContain(
        `command: 'jovie ${page}'`
      );
      expect(cliSource, `CLI implementation must implement ${page}`).toContain(
        path
      );
    }

    expect(cliSource).not.toMatch(
      /path: \['\w+', '(update|delete|patch|put|write)'\]/i
    );
  });

  it('titles the route with the same heading the hero renders', () => {
    expect(metadata.title).toEqual({
      absolute: 'Jovie API for public profiles',
    });
    expect(metadata.alternates?.canonical).toBe(
      `https://jov.ie${APP_ROUTES.DEVELOPERS}`
    );
    expect(metadata.openGraph).toMatchObject({
      title: 'Jovie API for public profiles',
      url: `https://jov.ie${APP_ROUTES.DEVELOPERS}`,
      images: [marketingOgImage('developers')],
    });
  });

  it('links the API policy with the same title the policy page uses', async () => {
    render(await DevelopersPage());

    expect(
      screen.getByRole('link', { name: API_VERSIONING_POLICY_TITLE })
    ).toHaveAttribute('href', '/api-versioning');
    expect(
      screen.getByRole('region', { name: 'Machine-readable resources' })
    ).toContainElement(screen.getByRole('link', { name: 'llms-full.txt' }));
  });
});

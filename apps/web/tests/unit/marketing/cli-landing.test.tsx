import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import CliPage from '@/app/(marketing)/cli/page';
import {
  CLI_DOCUMENTED_COMMANDS,
  CLI_FAQ_ITEMS,
  CLI_HEADLINE,
  CLI_LINK_COMMAND,
  CLI_PRIMARY_CTA_LABEL,
  CLI_SUBTITLE,
  CliLandingPage,
} from '@/components/marketing/CliLandingPage';
import { MARKETING_ROUTE_MANIFEST } from '@/data/marketing';
import { CLI_WORKFLOWS_INTRO } from '@/data/marketing/cliLandingCopy';
import { isReservedUsername } from '@/lib/validation/username-core';
import { VISUAL_QA_VIEWPORTS } from '@/lib/visual-qa/viewports';

vi.mock('@/lib/analytics', () => ({
  track: vi.fn(),
  page: vi.fn(),
}));

function readWebSource(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

describe('CLI landing page', () => {
  it('documents only the verified CLI surface', () => {
    render(<CliLandingPage />);

    expect(
      screen.getByRole('heading', { level: 1, name: CLI_HEADLINE })
    ).toBeVisible();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Install' })
    ).toHaveClass('line-clamp-2');
    expect(
      screen.getByRole('heading', { level: 2, name: 'What you can do' })
    ).toHaveClass('line-clamp-2');
    expect(
      screen.getByRole('heading', { level: 2, name: 'CLI reference' })
    ).toHaveClass('line-clamp-2');
    expect(screen.getByText(CLI_SUBTITLE)).toBeVisible();
    expect(screen.getByTestId('marketing-section-hero')).toHaveAttribute(
      'data-marketing-variant',
      'split-screenshot-right'
    );
    expect(screen.getAllByText(CLI_LINK_COMMAND).length).toBeGreaterThan(0);
    expect(screen.getByTestId('cli-link-demo-player')).toBeInTheDocument();
    expect(screen.getByTestId('cli-copy-link-command')).toBeInTheDocument();
    expect(
      screen.getByTestId('marketing-section-content-prose')
    ).toHaveAttribute('data-marketing-variant', 'article-body');
    expect(screen.getByTestId('cli-hero-install')).toHaveAttribute(
      'href',
      '#install'
    );
    expect(screen.getByTestId('cli-hero-install')).toHaveTextContent(
      CLI_PRIMARY_CTA_LABEL
    );

    const pageText = document.body.textContent ?? '';
    expect(pageText).toContain('npx -y @jovie/cli --help');
    expect(pageText).toContain('music resolve USRC17607839');
    expect(pageText).toContain('npm install --global @jovie/cli');
    expect(pageText).toContain('jovie --version');
    expect(pageText).toContain('26.12.4');
    expect(pageText).toContain('No account');
    expect(pageText).toContain('No API key');
    expect(pageText).toContain('Remote MCP');
    expect(pageText).toContain('stdio MCP');
    expect(pageText).toContain('JSON output');
    expect(pageText).toContain('https://jov.ie/api/music/mcp');
    expect(pageText).toContain('exits 3');
    expect(pageText).toContain('UPSTREAM_FAILURE');
    expect(pageText).toContain(CLI_WORKFLOWS_INTRO);
    expect(pageText).toContain('Make a smart link');
    expect(pageText).toContain('Give a creator a profile');
    expect(pageText).toContain('Plug Jovie into an agent');
    expect(pageText).toContain('Get a profile');
    expect(pageText).toContain('Give a profile to an agent');
    expect(pageText).toContain('Build against Jovie');
    expect(pageText).toContain('Give Jovie to an agent');

    const reference = screen.getByRole('region', { name: 'CLI reference' });
    for (const item of CLI_DOCUMENTED_COMMANDS) {
      expect(within(reference).getAllByText(item.command)).toHaveLength(1);
      expect(within(reference).getByText(item.request)).toBeVisible();
    }

    expect(
      CLI_DOCUMENTED_COMMANDS.find(item => item.command === 'jovie skill')
        ?.request
    ).toBe('Prints the Jovie SKILL.md for agents');
    expect(
      CLI_DOCUMENTED_COMMANDS.some(
        item => item.command === 'jovie music resolve'
      )
    ).toBe(true);

    expect(screen.queryByText(/login/i, { selector: 'h2' })).toBeNull();
    expect(screen.queryByText(/oauth/i, { selector: 'h2' })).toBeNull();
    expect(screen.queryByText('npm publish')).toBeNull();

    for (const item of CLI_FAQ_ITEMS) {
      expect(screen.getByText(item.question)).toBeVisible();
    }
  });

  it('offers a stable link target for the published JavaScript client example', () => {
    render(<CliPage />);

    expect(
      screen.getByRole('heading', { level: 3, name: 'JavaScript client' })
    ).toHaveAttribute('id', 'javascript-client');
    expect(screen.getByText(/npm install @jovie\/cli/)).toBeVisible();
    expect(
      screen.getByText(/import \{ fetchArtist \} from '@jovie\/cli'/)
    ).toBeVisible();
    expect(readWebSource('../../packages/jovie-cli/src/index.ts')).toContain(
      'fetchArtist'
    );
  });

  it('docks the hero on the matte page background with no photo', () => {
    const { container } = render(<CliLandingPage />);
    const hero = container.querySelector(
      '[data-testid="marketing-section-hero"]'
    );
    expect(hero).not.toBeNull();
    expect(hero?.querySelector('[class*="hero-photo"]')).toBeNull();
    expect(container.innerHTML).not.toContain('marketing-hero%2F');
  });

  it('composes shared hero, prose, FAQ, and footer CTA primitives', () => {
    const source = readWebSource('components/marketing/CliLandingPage.tsx');
    const route = readWebSource('app/(marketing)/cli/page.tsx');

    expect(source).toContain('MarketingHero');
    expect(source).toContain("align='left'");
    expect(source).toContain('CliLinkDemoPlayer');
    expect(source).toContain('CliCopyCommandButton');
    expect(source).toContain('logos={false}');
    expect(source).toContain("width='prose'");
    expect(source).toContain('FaqSection');
    expect(source).toContain('MarketingFooterCta');
    // The closing CTA is a quiet link: no band title or body copy.
    expect(source).not.toMatch(/<MarketingFooterCta[^>]*\s(title|body)=/);
    expect(source).not.toMatch(/\.css['"]/);
    expect(route).toContain('export const revalidate = false');
    expect(route).toContain('CliLandingPage');
    expect(route).toContain('buildFaqSchema');
  });

  it('reserves geometry and clips overflow instead of shifting layout', () => {
    const source = readWebSource('components/marketing/CliLandingPage.tsx');
    const layout = readWebSource('app/(marketing)/layout.tsx');

    expect(source).toContain('overflow-x-auto');
    expect(source).not.toMatch(/\bhidden=\{/);
    expect(source).not.toMatch(/\bisLoading\b/);
    expect(layout).toContain('overflow-x-clip');
  });

  it('binds typed active variants for the seo recipe', () => {
    const entry = MARKETING_ROUTE_MANIFEST.find(item => item.url === '/cli');
    expect(entry).toMatchObject({
      glob: '(marketing)/cli/page.tsx',
      recipeId: 'seo',
      healthCheck: { path: '/cli', expected: 'page' },
    });
    expect(
      entry?.renderedSections.map(section =>
        section.kind === 'approved-section'
          ? `${section.sectionId}${section.variantId ? `/${section.variantId}` : ''}`
          : section.proposalId
      )
    ).toEqual([
      'hero/split-screenshot-right',
      'content-prose/article-body',
      'faq/structured-data-list',
      'cta/final-single-claim',
      'capture/email-only',
    ]);
  });

  it('keeps desktop and mobile review viewports at the canonical sizes', () => {
    expect(VISUAL_QA_VIEWPORTS.desktop).toEqual({ width: 1440, height: 900 });
    expect(VISUAL_QA_VIEWPORTS.mobile).toEqual({ width: 390, height: 844 });
  });

  it('stays inside the verified CLI command surface', () => {
    const packageRoot = resolve(process.cwd(), '../../packages/jovie-cli');
    const read = (file: string) =>
      readFileSync(resolve(packageRoot, 'src', file), 'utf8');
    const cliSource = `${read('cli.ts')}\n${read('commands.ts')}\n${read('cli-usage.ts')}`;
    const clientSource = read('client.ts');
    const linkSource = read('link.ts');
    const musicSource = read('music.ts');
    for (const item of CLI_DOCUMENTED_COMMANDS) {
      const words = item.command
        .replace(/^jovie /, '')
        .split(' ')
        .filter(word => !word.startsWith('<') && !word.startsWith('--'));
      expect(cliSource).toContain(
        words.length === 1
          ? `'${words[0]}'`
          : `path: [${words.map(word => `'${word}'`).join(', ')}]`
      );
      const route = item.request.match(/^(?:GET|POST) (\S+)/)?.[1];
      const apiSource = item.command.startsWith('jovie link')
        ? linkSource
        : item.command.startsWith('jovie music resolve')
          ? musicSource
          : clientSource;
      for (const part of route?.split(/\{\w+\}/) ?? []) {
        expect(apiSource).toContain(part);
      }
    }
    expect(cliSource).toContain('--base-url');
    expect(cliSource).toContain('--json');
    expect(cliSource).toContain('-h, --help');
    expect(cliSource).toContain('-v, --version');
    expect(cliSource).toContain('No login or API key');
    expect(isReservedUsername('cli')).toBe(true);
  });

  it('documents the published CLI Node engines range', () => {
    const packageJson = JSON.parse(
      readFileSync(
        resolve(process.cwd(), '../../packages/jovie-cli/package.json'),
        'utf8'
      )
    ) as { engines?: { node?: string } };
    const nodeFaq = CLI_FAQ_ITEMS.find(
      item => item.question === 'Which Node.js version does it need?'
    );

    expect(packageJson.engines?.node).toBe('>=24.24.0');
    expect(nodeFaq?.answer).toContain('Node.js 24.24.0');
    expect(nodeFaq?.answer).toContain('including Node 26');
    expect(nodeFaq?.answer).toContain('published package engines field');
  });

  it('lists each documented command exactly once in CLI reference', () => {
    render(<CliLandingPage />);
    const reference = screen.getByRole('region', { name: 'CLI reference' });
    for (const item of CLI_DOCUMENTED_COMMANDS) {
      expect(within(reference).getAllByText(item.command)).toHaveLength(1);
    }
    expect(screen.queryByRole('article')).toBeNull();
  });
});

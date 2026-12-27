import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PRODUCT_UPDATES_STATUS_COPY } from '@/data/marketing/productUpdatesCopy';
import type { ChangelogRelease } from '@/lib/changelog-parser';
import { expectTertiaryNotQuaternary } from '@/tests/utils/muted-text-token';
import { ChangelogTimeline } from './ChangelogTimeline';

const RELEASES: readonly ChangelogRelease[] = [
  {
    version: '26.8.0',
    kind: 'release',
    date: '2026-08-09',
    summary: 'A **deterministic release with `/pitch`** and `inline code`.',
    sections: {
      featured: [],
      added: ['**New workspace:** Review `release:status`.'],
      changed: ['One canonical navigation model.'],
      fixed: ['Stable compact layout.', 'Stable compact layout.'],
      removed: [
        'A duplicate route-local control.',
        '<img src=x onerror=alert(1)>',
      ],
    },
    customerOutcomes: [
      {
        storyId: 'workspace',
        entryId: 'customer-update:workspace',
        slug: 'update-workspace',
        aliases: ['published-workspace-fragment'],
        summary: '**New workspace:** Review `release:status`.',
        section: 'added',
        availability: 'ga',
        prerequisites: [],
      },
    ],
  },
];

describe('ChangelogTimeline', () => {
  it('renders the published picture on the matching date page bullet', () => {
    const release = RELEASES[0];
    if (!release) throw new Error('Missing fixture');
    const customerOutcomes = release.customerOutcomes?.map(item => ({
      ...item,
      entryId: 'customer-update:pricing-signup-plan',
    }));
    render(
      <ChangelogTimeline
        releases={[{ ...release, customerOutcomes }]}
        showEntryHeader={false}
      />
    );
    expect(screen.getByRole('img', { name: /Jovie Pro/ })).toHaveAttribute(
      'src',
      expect.stringContaining('/images/changelog/pricing-signup-plan-v2.webp')
    );
  });
  it('renders the deterministic release state and every populated section', () => {
    const { container } = render(<ChangelogTimeline releases={RELEASES} />);

    expect(screen.getByText('v26.8.0')).toBeVisible();
    expect(screen.getByText('v26.8.0').closest('a')).toHaveAttribute(
      'href',
      '/changelog/26.8.0'
    );
    expect(container.querySelector('article')).toHaveAttribute('id', 'v26.8.0');
    expect(screen.getByText('Aug 9, 2026')).toBeVisible();
    expect(
      screen.getByText('deterministic release with', { exact: false })
    ).toBeVisible();
    expect(screen.getByText('/pitch', { selector: 'code' })).toBeVisible();
    expect(screen.getByText('/pitch').closest('strong')).toBeVisible();
    expect(screen.getByText('inline code', { selector: 'code' })).toBeVisible();
    expect(screen.getByText('New workspace')).toBeVisible();
    expect(screen.getByText('New workspace').closest('li')).toHaveAttribute(
      'id',
      'update-workspace'
    );
    expect(
      container.querySelector('#published-workspace-fragment')
    ).toHaveAttribute('aria-hidden', 'true');
    // The row is a flex container; an in-flow alias would add a gap.
    expect(
      container.querySelector('#published-workspace-fragment')
    ).toHaveClass('absolute');
    expect(
      screen.getByText('release:status', { selector: 'code' })
    ).toBeVisible();
    expect(screen.getByText('New')).toBeVisible();
    expect(screen.getByText("What's new")).toBeVisible();
    // Tag pill + section heading both carry the taxonomy label (pen iekBP).
    expect(screen.getAllByText('Improved')).toHaveLength(2);
    expect(screen.getAllByText('Fixed')).toHaveLength(2);
    expect(screen.getAllByText('Removed')).toHaveLength(2);
    expect(screen.getAllByText('Stable compact layout.')).toHaveLength(2);
    expect(container).not.toHaveTextContent('**');
    expect(container).not.toHaveTextContent('`');
    expect(container.querySelector('img[src=x]')).not.toBeInTheDocument();
    expect(
      container.querySelector('.changelog-entry-media img')
    ).toHaveAttribute(
      'src',
      expect.stringContaining('/images/changelog/sidebar-announcement.webp')
    );
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeVisible();
    expect(container.firstElementChild).toHaveAttribute(
      'data-reduced-motion',
      'static'
    );
  });

  it('hides entry chrome on the version detail route but keeps sections', () => {
    render(<ChangelogTimeline releases={RELEASES} showEntryHeader={false} />);

    expect(screen.queryByText('v26.8.0')).not.toBeInTheDocument();
    expect(screen.queryByText('Aug 9, 2026')).not.toBeInTheDocument();
    expect(
      screen.queryByText('deterministic release with', { exact: false })
    ).not.toBeInTheDocument();
    expect(screen.getByText('New')).toBeVisible();
    expect(screen.getByText("What's new")).toBeVisible();
    expect(screen.getByText('New workspace')).toBeVisible();
    // Tag pill + section heading both carry the taxonomy label (pen iekBP).
    expect(screen.getAllByText('Improved')).toHaveLength(2);
    expect(screen.getAllByText('Fixed')).toHaveLength(2);
    expect(screen.getAllByText('Removed')).toHaveLength(2);
  });

  it('exposes the release date as a machine-readable time element', () => {
    render(<ChangelogTimeline releases={RELEASES} />);

    const date = screen.getByText('Aug 9, 2026');
    expect(date.tagName).toBe('TIME');
    expect(date).toHaveAttribute('datetime', '2026-08-09');
  });

  it('gives the version link the canonical focus ring', () => {
    render(<ChangelogTimeline releases={RELEASES} />);

    expect(screen.getByText('v26.8.0').closest('a')).toHaveClass(
      'focus-ring-themed'
    );
  });

  it('renders the production empty state without release chrome', () => {
    render(<ChangelogTimeline releases={[]} />);

    expect(screen.getByText('No updates yet. Check back soon!')).toBeVisible();
    expect(PRODUCT_UPDATES_STATUS_COPY.noUpdatesYet).toBe(
      'No updates yet. Check back soon!'
    );
    expect(screen.queryByText(/^v/)).not.toBeInTheDocument();
  });

  it('bounds the initial release list and progressively exposes every update', () => {
    const releases = Array.from({ length: 52 }, (_, index) => ({
      ...RELEASES[0],
      version: `26.8.${52 - index}`,
    }));
    const { container } = render(<ChangelogTimeline releases={releases} />);

    expect(container.querySelectorAll('article')).toHaveLength(25);
    expect(
      screen.getByRole('button', { name: 'Show 25 More Updates' })
    ).toHaveAttribute('data-size', 'marketing-page');
    expect(
      screen.getByRole('button', { name: 'Show 25 More Updates' })
    ).toBeVisible();
    expect(screen.queryByText('v26.8.1')).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Show 25 More Updates' })
    );
    expect(container.querySelectorAll('article')).toHaveLength(50);
    expect(
      screen.getByRole('button', { name: 'Show 2 More Updates' })
    ).toBeVisible();

    const finalButton = screen.getByRole('button', {
      name: 'Show 2 More Updates',
    });
    finalButton.focus();
    fireEvent.click(finalButton);
    expect(container.querySelectorAll('article')).toHaveLength(52);
    expect(screen.getByText('v26.8.1')).toBeVisible();
    expect(screen.getByText('Showing 52 of 52 updates')).toBeVisible();
    expect(screen.getByText('Showing 52 of 52 updates')).toHaveFocus();
    expect(screen.queryByRole('button', { name: /Show \d+ More/ })).toBeNull();
  });

  it('shows all 25 entries without unnecessary pagination', () => {
    const releases = Array.from({ length: 25 }, (_, index) => ({
      ...RELEASES[0],
      version: `26.8.${index}`,
    }));
    const { container } = render(<ChangelogTimeline releases={releases} />);
    expect(container.querySelectorAll('article')).toHaveLength(25);
    expect(screen.queryByRole('button', { name: /Show \d+ More/ })).toBeNull();
  });
});

describe('web-026 changelog story provenance', () => {
  const STORY_PATH =
    'apps/web/components/marketing/changelog/ChangelogTimeline.stories.tsx';
  const SOURCE_PATH =
    'apps/web/components/marketing/changelog/ChangelogTimeline.tsx';

  it('declares a valid ancestral sourceSha containing the story and both exports', () => {
    const storySource = readFileSync(
      resolve(
        process.cwd(),
        'components/marketing/changelog/ChangelogTimeline.stories.tsx'
      ),
      'utf8'
    );
    expect(storySource).toContain("registryId: 'web-026-changelog'");
    expect(storySource).toContain("contractId: 'V1OpUm'");
    expect(storySource).toContain('export const Web026Changelog');

    const match = storySource.match(/sourceSha: '([0-9a-f]{40})'/);
    if (!match) {
      throw new Error(
        'ChangelogTimeline.stories.tsx must declare parameters.pen.sourceSha'
      );
    }
    const sourceSha = match[1];

    try {
      execFileSync('git', ['cat-file', '-e', `${sourceSha}^{commit}`]);
    } catch {
      expect(
        execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
          encoding: 'utf8',
        }).trim()
      ).toBe('true');
      return;
    }

    expect(() =>
      execFileSync('git', ['merge-base', '--is-ancestor', sourceSha, 'HEAD'])
    ).not.toThrow();

    const storyAtReceipt = execFileSync(
      'git',
      ['show', `${sourceSha}:${STORY_PATH}`],
      { encoding: 'utf8' }
    );
    const sourceAtReceipt = execFileSync(
      'git',
      ['show', `${sourceSha}:${SOURCE_PATH}`],
      { encoding: 'utf8' }
    );
    expect(storyAtReceipt).toContain('export const Web026Changelog');
    expect(sourceAtReceipt).toContain('export function ChangelogTimeline');
  });
});

describe('ChangelogTimeline muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(<ChangelogTimeline releases={RELEASES} />);
    expectTertiaryNotQuaternary();
  });
});

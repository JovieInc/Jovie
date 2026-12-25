import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import { Search } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import * as pageToolbarClasses from '@/components/molecules/page-toolbar-classes';
import {
  PAGE_TOOLBAR_ACTION_BUTTON_CLASS,
  PAGE_TOOLBAR_BACK_LINK_CLASS,
  PAGE_TOOLBAR_BACK_LINK_LABEL_CLASS,
  PAGE_TOOLBAR_START_CLASS,
  PAGE_TOOLBAR_TAB_ACTIVE_CLASS,
  PAGE_TOOLBAR_TAB_BUTTON_CLASS,
  PageToolbar,
  PageToolbarActionButton,
  PageToolbarBackLink,
  PageToolbarTabButton,
  TABLE_TOOLBAR_SHELL_CLASS,
} from '@/components/organisms/table/molecules/PageToolbar';
import { findPageToolbarPrimaryCtaViolations } from '../../app/app-ia-static-guard';

type MockButtonProps = ComponentProps<'button'> & {
  readonly asChild?: boolean;
  readonly size?: string;
  readonly variant?: string;
};

vi.mock('@jovie/ui', async importOriginal => {
  const actual = await importOriginal<typeof import('@jovie/ui')>();
  return {
    ...actual,
    Button: ({
      children,
      asChild,
      className,
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledBy,
      title,
      size: _size,
      variant: _variant,
      ...props
    }: MockButtonProps) => {
      const mergeClassNames = (...classNames: Array<string | undefined>) =>
        classNames.filter(Boolean).join(' ');

      if (
        asChild &&
        children &&
        typeof children === 'object' &&
        'props' in children
      ) {
        const childProps = (
          children as {
            readonly props?: {
              readonly children?: ReactNode;
              readonly className?: string;
              readonly href?: string;
            };
          }
        ).props;

        return (
          <a
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            title={title}
            href={childProps?.href}
            className={mergeClassNames(className, childProps?.className)}
          >
            {childProps?.children}
          </a>
        );
      }

      return (
        <button
          type='button'
          className={className}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          title={title}
          {...props}
        >
          {children}
        </button>
      );
    },
    TooltipShortcut: ({
      children,
      contentVariant,
    }: {
      readonly children: ReactNode;
      readonly contentVariant?: 'compact' | 'rich';
    }) => <span data-tooltip-content-variant={contentVariant}>{children}</span>,
  };
});

describe('PageToolbar buttons', () => {
  it('renders a flat toolbar shell by default', () => {
    const { container } = render(
      <PageToolbar start={<span>Start</span>} end={<span>End</span>} />
    );
    const toolbar = container.firstElementChild;

    expect(toolbar).toHaveClass('bg-transparent');
    expect(toolbar).not.toHaveClass('border-b');
  });

  it('locks the shared table toolbar shell to the 40px page toolbar height', () => {
    expect(TABLE_TOOLBAR_SHELL_CLASS).toContain('h-10');
    expect(TABLE_TOOLBAR_SHELL_CLASS).toContain('min-h-10');
    expect(TABLE_TOOLBAR_SHELL_CLASS).not.toContain('h-11');
    expect(TABLE_TOOLBAR_SHELL_CLASS).not.toContain('min-h-11');
  });

  it('keeps the start cluster inset so hover and focus rings are not clipped', () => {
    const { container } = render(
      <PageToolbar start={<span>Start</span>} end={<span>End</span>} />
    );
    const start = container.firstElementChild?.firstElementChild;

    expect(PAGE_TOOLBAR_START_CLASS).toContain('overflow-x-auto');
    expect(PAGE_TOOLBAR_START_CLASS).toContain('p-0.5');
    expect(PAGE_TOOLBAR_START_CLASS).toContain('-m-0.5');
    expect(PAGE_TOOLBAR_START_CLASS).not.toContain('overflow-y-hidden');
    expect(start).toHaveClass('overflow-x-auto', 'p-0.5', '-m-0.5');
    expect(start?.className).not.toContain('overflow-y-hidden');
  });

  it('forwards data-testid onto the toolbar shell', () => {
    const { container } = render(
      <PageToolbar
        start={<span>Start</span>}
        end={<span>End</span>}
        data-testid='page-toolbar-under-test'
      />
    );
    const toolbar = container.firstElementChild;

    expect(toolbar).toHaveAttribute('data-testid', 'page-toolbar-under-test');
  });

  it('adds an explicit top divider when requested', () => {
    const { container } = render(
      <PageToolbar
        start={<span>Start</span>}
        end={<span>End</span>}
        topDivider
      />
    );
    const toolbar = container.firstElementChild;

    expect(toolbar).toHaveClass('border-t', 'border-subtle');
  });

  it('renders action buttons accessibly', () => {
    render(<PageToolbarActionButton label='Display' icon={<Search />} />);

    const button = screen.getByRole('button', { name: 'Display' });
    expect(button).toBeInTheDocument();
    expect(button).toBeEnabled();
  });

  it('marks active tab buttons as pressed', () => {
    render(<PageToolbarTabButton label='Releases' active />);

    const button = screen.getByRole('button', { name: 'Releases' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).not.toHaveAttribute('aria-selected');
  });

  it('exposes tab semantics when a toolbar control is a tab', () => {
    render(
      <PageToolbarTabButton
        id='releases-tab'
        label='Releases'
        active
        role='tab'
        tabIndex={0}
        ariaControls='releases-panel'
      />
    );

    const tab = screen.getByRole('tab', { name: 'Releases' });
    expect(tab).toHaveAttribute('id', 'releases-tab');
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(tab).not.toHaveAttribute('aria-pressed');
    expect(tab).toHaveAttribute('aria-controls', 'releases-panel');
    expect(tab).toHaveAttribute('tabIndex', '0');
  });

  it('keeps tab labels on one line instead of wrapping or shrinking', () => {
    // A narrow toolbar scrolls its tab rail; a tab must never clip to
    // "In Progre" or wrap onto a second line.
    expect(PAGE_TOOLBAR_TAB_BUTTON_CLASS).toContain('shrink-0');
    expect(PAGE_TOOLBAR_TAB_BUTTON_CLASS).toContain('whitespace-nowrap');
  });

  it('keeps inactive view tabs quiet and gives the active view a surface, not a ring', () => {
    expect(PAGE_TOOLBAR_TAB_BUTTON_CLASS).toContain('text-tertiary-token');
    expect(PAGE_TOOLBAR_TAB_ACTIVE_CLASS).toContain('bg-surface-1');
    expect(PAGE_TOOLBAR_TAB_ACTIVE_CLASS).not.toContain('ring-');
  });

  it('keeps toolbar actions borderless and transparent until hover or keyboard focus', () => {
    expect(PAGE_TOOLBAR_ACTION_BUTTON_CLASS).toContain('rounded-full');
    expect(PAGE_TOOLBAR_ACTION_BUTTON_CLASS).toContain('border-0');
    expect(PAGE_TOOLBAR_ACTION_BUTTON_CLASS).toContain('bg-transparent');
    expect(PAGE_TOOLBAR_ACTION_BUTTON_CLASS).toContain('hover:bg-surface-1');
    expect(PAGE_TOOLBAR_ACTION_BUTTON_CLASS).toContain(
      'focus-visible:bg-surface-1'
    );
  });

  it('keeps action hover paint-only while retaining a keyboard focus ring', () => {
    render(<PageToolbarActionButton label='Display' />);

    const button = screen.getByRole('button', { name: 'Display' });
    expect(button).toHaveClass(
      'border-0',
      'hover:bg-surface-1',
      'focus-visible:ring-2',
      'focus-visible:ring-focus/16'
    );
    expect(button.className).not.toMatch(
      /\b(?:group-)?hover:border-(?:[xytrbl]-)?\d/
    );
  });

  it('keeps icon-only actions accessible', () => {
    render(
      <PageToolbarActionButton
        label='Preview'
        icon={<Search />}
        iconOnly
        ariaLabel='Toggle preview'
        tooltipLabel='Toggle preview'
      />
    );

    const button = screen.getByRole('button', { name: 'Toggle preview' });
    expect(button).toBeInTheDocument();
    expect(button).toBeEnabled();
    expect(button.parentElement).toHaveAttribute(
      'data-tooltip-content-variant',
      'compact'
    );
  });

  it('exposes the toolbar itself for container measurement', () => {
    const ref = { current: null };
    render(
      <PageToolbar ref={ref} data-testid='measured-toolbar' tabs='Stages' />
    );
    expect(ref.current).toBe(screen.getByTestId('measured-toolbar'));
  });

  it('renders back links as real navigation with a mobile-collapsed label', () => {
    render(
      <PageToolbarBackLink
        href='/app/releases'
        label='Releases'
        ariaLabel='Back to releases'
      />
    );

    const link = screen.getByRole('link', { name: 'Back to releases' });
    const label = within(link).getByText('Releases');

    expect(link).toHaveAttribute('href', '/app/releases');
    expect(link).toHaveClass(...PAGE_TOOLBAR_BACK_LINK_CLASS.split(' '));
    expect(label).toHaveClass(...PAGE_TOOLBAR_BACK_LINK_LABEL_CLASS.split(' '));
    expect(link.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('rejects the deliberate-red fake breadcrumb fixture without navigation', () => {
    render(
      <PageToolbar
        start={
          <div
            data-testid='fake-release-task-breadcrumb'
            data-deliberate-red='release-task-toolbar-breadcrumb'
          >
            <span>Releases</span>
            <span aria-hidden='true'>/</span>
            <span>A release title that only looks truncated</span>
            <span aria-hidden='true'>/</span>
            <span>Tasks</span>
          </div>
        }
      />
    );

    const fakeBreadcrumb = screen.getByTestId('fake-release-task-breadcrumb');
    expect(fakeBreadcrumb).toHaveAttribute(
      'data-deliberate-red',
      'release-task-toolbar-breadcrumb'
    );
    expect(
      within(fakeBreadcrumb).queryByRole('link', { name: /back to releases/i })
    ).toBeNull();
  });
});

describe('PageToolbar primary CTA guard', () => {
  const webRoot = resolve(__dirname, '../../../..');

  function readProductionTsxFiles(directory: string) {
    const files: Array<{ path: string; source: string }> = [];
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolutePath = join(directory, entry.name);
      if (entry.isDirectory()) {
        files.push(...readProductionTsxFiles(absolutePath));
      } else if (
        entry.name.endsWith('.tsx') &&
        !/\.(?:test|stories)\.tsx$/.test(entry.name)
      ) {
        files.push({
          path: relative(webRoot, absolutePath).replaceAll('\\', '/'),
          source: readFileSync(absolutePath, 'utf8'),
        });
      }
    }
    return files;
  }

  it('allows one primary pill plus secondary toolbar actions', () => {
    const compliant = `
      const toolbarEnd = (
        <>
          <Button size='sm'>Create</Button>
          <Button variant='secondary' size='sm'>Cancel</Button>
        </>
      );
      export function Fixture() {
        return <PageToolbar start={<span>Tasks</span>} end={toolbarEnd} />;
      }
    `;

    expect(
      findPageToolbarPrimaryCtaViolations([
        { path: 'CompliantToolbar.tsx', source: compliant },
      ])
    ).toEqual([]);
  });

  it('catches two primary pills in one toolbar independently', () => {
    const violation = `
      export function Fixture() {
        return (
          <PageToolbar
            start={<Button>Create</Button>}
            end={<Button variant='primary'>Import</Button>}
          />
        );
      }
    `;

    expect(
      findPageToolbarPrimaryCtaViolations([
        { path: 'ViolatingToolbar.tsx', source: violation },
      ])
    ).toEqual([
      'ViolatingToolbar.tsx: PageToolbar has 2 primary pill CTAs (maximum 1)',
    ]);
  });

  it('keeps every production PageToolbar at one primary pill CTA or fewer', {
    timeout: 60_000,
  }, () => {
    const files = [
      ...readProductionTsxFiles(join(webRoot, 'app')),
      ...readProductionTsxFiles(join(webRoot, 'components')),
    ];

    expect(findPageToolbarPrimaryCtaViolations(files)).toEqual([]);
  });
});

describe('PageToolbar class re-exports (JOV-8873)', () => {
  it('re-exports the shared molecule toolbar classes unchanged', () => {
    expect(PAGE_TOOLBAR_ACTION_BUTTON_CLASS).toBe(
      pageToolbarClasses.PAGE_TOOLBAR_ACTION_BUTTON_CLASS
    );
    expect(PAGE_TOOLBAR_ACTION_BUTTON_CLASS).toContain('h-7');
    expect(PAGE_TOOLBAR_ACTION_BUTTON_CLASS).not.toContain('h-8');
  });
});

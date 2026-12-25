import {
  ACTION_BUTTON_FACE_CLASSNAME,
  ACTION_BUTTON_PRESET,
} from '@jovie/ui/atoms/button-contract';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  PAGE_TOOLBAR_ACTION_BUTTON_CLASS,
  PAGE_TOOLBAR_TAB_BUTTON_CLASS,
  PageToolbar,
  PageToolbarActionButton,
  PageToolbarBackLink,
  PageToolbarTabButton,
} from './PageToolbar';

vi.mock('next/link', () => ({
  __esModule: true,
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...rest
  }: {
    href: string;
    children: ReactNode;
    prefetch?: boolean;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

// JOV-17016: toolbar action tooltips omit shortcut props.
describe('PageToolbar control geometry', () => {
  it('exposes the toolbar itself for container measurement', () => {
    const ref = { current: null };
    render(
      <PageToolbar ref={ref} data-testid='measured-toolbar' tabs='Stages' />
    );
    expect(ref.current).toBe(screen.getByTestId('measured-toolbar'));
  });

  it('keeps view tabs on the 28px control height so the bar renders at 40px', () => {
    // 28px tab + py-1.5 = min-h-10. A taller tab pushes the bar past the
    // Pen ftsrB height and off the height of the action buttons beside it.
    const tabHeights = PAGE_TOOLBAR_TAB_BUTTON_CLASS.split(' ').filter(token =>
      /^h-/.test(token)
    );
    const actionHeights = PAGE_TOOLBAR_ACTION_BUTTON_CLASS.split(' ').filter(
      token => /^h-\d/.test(token)
    );
    expect(tabHeights).toEqual(['h-7']);
    expect(actionHeights).toEqual(['h-7']);
    expect(PAGE_TOOLBAR_ACTION_BUTTON_CLASS).toContain(
      ACTION_BUTTON_FACE_CLASSNAME
    );
    expect(ACTION_BUTTON_PRESET.visibleHeightPx).toBe(28);
  });
});

describe('PageToolbar', () => {
  it('switches tabs and runs toolbar actions', async () => {
    const user = userEvent.setup();
    const onDrafts = vi.fn();
    const onDisplay = vi.fn();
    render(
      <PageToolbar
        start={
          <>
            <PageToolbarTabButton label='All' active />
            <PageToolbarTabButton label='Drafts' onClick={onDrafts} />
          </>
        }
        end={
          <PageToolbarActionButton
            label='Display'
            ariaLabel='Display options'
            onClick={onDisplay}
          />
        }
      />
    );

    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await user.click(screen.getByRole('button', { name: 'Drafts' }));
    expect(onDrafts).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Display options' }));
    expect(onDisplay).toHaveBeenCalledTimes(1);
  });

  it('keeps disabled actions inert for read-only viewers', async () => {
    const user = userEvent.setup();
    const onImport = vi.fn();
    render(
      <PageToolbar
        start={<PageToolbarTabButton label='All' active />}
        end={
          <PageToolbarActionButton
            label='Import'
            ariaLabel='Import contacts'
            disabled
            onClick={onImport}
          />
        }
      />
    );

    const action = screen.getByRole('button', { name: 'Import contacts' });
    expect(action).toBeDisabled();
    await user.click(action);
    expect(onImport).not.toHaveBeenCalled();
  });

  it('renders only the start slot when there are no actions', () => {
    const { container } = render(
      <PageToolbar
        data-testid='toolbar'
        topDivider
        start={<PageToolbarTabButton label='All' active />}
      />
    );

    const toolbar = screen.getByTestId('toolbar');
    expect(toolbar).toHaveAttribute('data-top-divider', 'true');
    expect(toolbar.children).toHaveLength(1);
    expect(container.querySelectorAll('button')).toHaveLength(1);
  });

  it('names the back link after its destination', () => {
    render(
      <PageToolbar
        start={<PageToolbarBackLink href='/app/releases' label='Releases' />}
      />
    );

    expect(
      screen.getByRole('link', { name: 'Back to Releases' })
    ).toHaveAttribute('href', '/app/releases');
  });

  it.each([
    [
      'tabs and actions',
      <PageToolbar
        key='full'
        start={
          <>
            <PageToolbarTabButton label='All' active />
            <PageToolbarTabButton label='Drafts' />
          </>
        }
        end={
          <PageToolbarActionButton
            label='Display'
            ariaLabel='Display options'
          />
        }
      />,
    ],
    [
      'start only',
      <PageToolbar
        key='start'
        start={<PageToolbarBackLink href='/app/releases' label='Releases' />}
      />,
    ],
    [
      'read-only actions',
      <PageToolbar
        key='readonly'
        start={<PageToolbarTabButton label='All' active />}
        end={
          <PageToolbarActionButton
            label='Import'
            ariaLabel='Import contacts'
            disabled
          />
        }
      />,
    ],
    [
      'long content',
      <PageToolbar
        key='long'
        start={
          <PageToolbarBackLink
            href='/app/releases'
            label='Releases From The Extraordinarily Long Named Midnight Orchestra Collective'
          />
        }
        end={
          <PageToolbarActionButton
            label='Display Options For Every Column'
            ariaLabel='Display options'
          />
        }
      />,
    ],
    [
      'rtl',
      <div key='rtl' dir='rtl' lang='ar'>
        <PageToolbar
          start={
            <>
              <PageToolbarBackLink href='/app/releases' label='الإصدارات' />
              <PageToolbarTabButton label='الكل' active />
            </>
          }
          end={
            <PageToolbarActionButton label='العرض' ariaLabel='خيارات العرض' />
          }
        />
      </div>,
    ],
  ])('has no accessibility violations with %s', async (_name, ui) => {
    const { container } = render(ui);
    await expectNoA11yViolations(container);
  });

  it('joins slot groups with one divider each and puts the primary action last', () => {
    const { container } = render(
      <PageToolbar
        tabs={<PageToolbarTabButton label='All' active />}
        filters={<PageToolbarActionButton label='Filter' />}
        meta={<span>42 Releases</span>}
        view={<PageToolbarActionButton label='Sort' />}
        primaryAction={<button type='button'>Add</button>}
      />
    );
    // Three start groups and one end group: two dividers on the left, none
    // before the lone view group.
    expect(
      container.querySelectorAll('[data-page-toolbar-divider]')
    ).toHaveLength(2);
    const buttons = screen.getAllByRole('button');
    expect(buttons.at(-1)).toHaveTextContent('Add');
  });
});

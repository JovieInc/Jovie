import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../test-utils/a11y';

import { Link } from './link';

describe('Link', () => {
  it('wraps long unbroken URLs within the parent', () => {
    const url = `https://example.invalid/${'x'.repeat(2000)}`;
    render(<Link href={url}>{url}</Link>);
    expect(screen.getByRole('link')).toHaveClass('max-w-full', 'wrap-anywhere');
  });

  it('deliberate-red: disables color transitions when reduced motion is requested', () => {
    render(<Link href='/docs'>Documentation</Link>);

    expect(screen.getByRole('link', { name: 'Documentation' })).toHaveClass(
      'motion-reduce:transition-none'
    );
  });

  it('renders anchor with canonical link variant attrs', () => {
    render(
      <Link href='/docs' data-testid='link'>
        Documentation
      </Link>
    );

    const link = screen.getByTestId('link');
    expect(link.tagName).toBe('A');
    expect(link).toHaveAttribute('data-variant', 'link');
    expect(link).toHaveAttribute('data-appearance', 'default');
    expect(link).toHaveAttribute('data-state', 'idle');
    expect(link).not.toHaveAttribute('data-reserved-label');
    expect(link.className).toContain('text-app');
    expect(link.className).toContain('font-medium');
    expect(link.className).toContain('text-(--color-link-default)');
    expect(link.className).toContain('visited:text-(--color-link-visited)');
  });

  it('expands a compact link hit target without changing its face geometry', () => {
    render(
      <Link
        href='/signin'
        variant='compact'
        touchTarget
        className='compact-link-face'
      >
        Sign in
      </Link>
    );

    const link = screen.getByRole('link', { name: 'Sign in' });
    expect(link).toHaveClass('compact-link-face');
    expect(link).toHaveClass('btn-linear-login', 'focus-ring-themed');
    expect(link.className).not.toContain('text-app');
    expect(link.className).toContain('before:h-full');
    expect(link.className).toContain('before:min-h-11');
    expect(link.className).toContain('before:w-full');
    expect(link.className).toContain('before:min-w-11');
    expect(link.className).not.toMatch(/(?:^|\s)h-11(?:\s|$)/);
  });

  it.each([false, true])(
    'reserves a label on the real anchor while preserving focus, refs and events (asChild=%s)',
    asChild => {
      const ref = createRef<HTMLAnchorElement>();
      const childRef = createRef<HTMLAnchorElement>();
      const onClick = vi.fn(event => event.preventDefault());
      const childClick = vi.fn(event => event.preventDefault());
      render(
        asChild ? (
          <Link asChild ref={ref} reserveLabel='Sign in' onClick={onClick}>
            <a ref={childRef} href='/signin' onClick={childClick}>
              Sign in
            </a>
          </Link>
        ) : (
          <Link
            ref={ref}
            href='/signin'
            reserveLabel='Sign in'
            onClick={onClick}
          >
            Sign in
          </Link>
        )
      );
      const link = screen.getByRole('link', { name: 'Sign in' });
      expect(link).toHaveAttribute('data-reserved-label', 'Sign in');
      expect(link).toHaveAttribute('href', '/signin');
      expect(ref.current).toBe(link);
      if (asChild) expect(childRef.current).toBe(link);
      const labelNodes = Array.from(link.childNodes);
      link.replaceChildren();
      expect(screen.getByRole('link', { name: 'Sign in' })).toBe(link);
      link.focus();
      expect(link).toHaveFocus();
      link.append(...labelNodes);
      expect(link).toHaveTextContent('Sign in');
      expect(link).toHaveFocus();
      link.click();
      expect(onClick).toHaveBeenCalledTimes(1);
      expect(childClick).toHaveBeenCalledTimes(asChild ? 1 : 0);
    }
  );

  it('keeps an explicit accessible name when reserving a shorter visible label', () => {
    render(
      <Link href='/artist' reserveLabel='Open' aria-label='Open artist profile'>
        Open
      </Link>
    );
    expect(
      screen.getByRole('link', { name: 'Open artist profile' })
    ).toHaveTextContent('Open');
  });

  it.each([false, true])(
    'preserves disabled navigation and handler behavior with a reserved label (asChild=%s)',
    asChild => {
      const onClick = vi.fn();
      render(
        asChild ? (
          <Link asChild reserveLabel='Sign in' disabled onClick={onClick}>
            <a href='/signin'>Sign in</a>
          </Link>
        ) : (
          <Link
            href='/signin'
            reserveLabel='Sign in'
            disabled
            onClick={onClick}
          >
            Sign in
          </Link>
        )
      );
      const link = screen.getByRole('link', { name: 'Sign in' });
      const click = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
      });
      expect(link.dispatchEvent(click)).toBe(false);
      expect(click.defaultPrevented).toBe(true);
      expect(onClick).not.toHaveBeenCalled();
      expect(link).toHaveAttribute('aria-disabled', 'true');
    }
  );

  it('marks visited preview state', () => {
    render(
      <Link href='/visited' visited data-testid='visited-link'>
        Visited
      </Link>
    );

    expect(screen.getByTestId('visited-link')).toHaveAttribute(
      'data-state',
      'visited'
    );
  });

  it('ships active state styling via :active and data-state selectors', () => {
    render(
      <Link href='/current' active data-testid='active-link'>
        Current
      </Link>
    );

    const link = screen.getByTestId('active-link');
    expect(link).toHaveAttribute('data-state', 'active');
    expect(link.className).toContain('active:text-(--color-link-hover)');
    expect(link.className).toContain(
      'data-[state=active]:text-(--color-link-hover)'
    );
  });

  it('applies disabled state with aria-disabled and state tokens', () => {
    render(
      <Link href='/off' disabled data-testid='disabled-link'>
        Disabled
      </Link>
    );

    const link = screen.getByTestId('disabled-link');
    expect(link).toHaveAttribute('data-state', 'disabled');
    expect(link).toHaveAttribute('aria-disabled', 'true');
    expect(link.className).toContain('pointer-events-none');
    expect(link.className).toContain('text-(--color-text-disabled-token)');
    expect(link.className).toContain('opacity-[var(--state-disabled-opacity)]');
  });

  it('prevents disabled links from navigating or calling consumer handlers', () => {
    const onClick = vi.fn();
    render(
      <Link href='/off' disabled onClick={onClick} data-testid='disabled-link'>
        Disabled
      </Link>
    );

    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    const dispatched = screen.getByTestId('disabled-link').dispatchEvent(click);

    expect(dispatched).toBe(false);
    expect(click.defaultPrevented).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('calls consumer handlers for enabled links', () => {
    const onClick = vi.fn(event => event.preventDefault());
    render(
      <Link href='/docs' onClick={onClick}>
        Documentation
      </Link>
    );

    screen.getByRole('link', { name: 'Documentation' }).click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('prioritizes disabled over active and visited in data-state', () => {
    render(
      <Link href='/off' disabled active visited data-testid='precedence-link'>
        Precedence
      </Link>
    );

    expect(screen.getByTestId('precedence-link')).toHaveAttribute(
      'data-state',
      'disabled'
    );
  });

  it('composes onto a single child element via asChild (Radix Slot)', () => {
    const onClick = vi.fn();
    render(
      <Link asChild active data-testid='slot-link'>
        <button type='button' onClick={onClick}>
          Composed
        </button>
      </Link>
    );

    const child = screen.getByTestId('slot-link');
    expect(child.tagName).toBe('BUTTON');
    expect(child).toHaveAttribute('data-variant', 'link');
    expect(child).toHaveAttribute('data-state', 'active');
    expect(child.className).toContain('text-(--color-link-default)');
    child.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('lets consumer className override base classes in the variant={null} composition path', () => {
    // This is the composition contract the ad-hoc anchor migrations rely on:
    // with variant={null}, a consumer className prop merges over the base via
    // tailwind-merge (font-size is a deduped conflict group, so the base size
    // is dropped).
    render(
      <Link
        href='/plain'
        variant={null}
        className='text-sm'
        data-testid='override-link'
      >
        Override
      </Link>
    );

    const link = screen.getByTestId('override-link');
    expect(link.className).toContain('text-sm');
    expect(link.className).not.toContain('text-app');
  });

  it('omits variant classes when variant is null (composition escape hatch)', () => {
    render(
      <Link href='/plain' variant={null} data-testid='null-variant-link'>
        Plain
      </Link>
    );

    const link = screen.getByTestId('null-variant-link');
    expect(link).toHaveAttribute('data-variant', 'link');
    expect(link).toHaveAttribute('data-appearance', 'unstyled');
    expect(link.className).not.toContain('text-(--color-link-default)');
    expect(link.className).not.toContain('visited:text-(--color-link-visited)');
  });
});

describe('Link interaction', () => {
  it('activates on click and on Enter from the keyboard', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn(event => event.preventDefault());
    render(
      <Link href='/docs' onClick={onClick}>
        Documentation
      </Link>
    );

    const link = screen.getByRole('link', { name: 'Documentation' });
    await user.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);

    link.blur();
    await user.tab();
    expect(link).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('ignores click and Enter while disabled', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Link href='/off' disabled onClick={onClick}>
        Unavailable destination
      </Link>
    );

    const link = screen.getByRole('link', { name: 'Unavailable destination' });
    await user.click(link);
    link.focus();
    await user.keyboard('{Enter}');
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('Link accessibility', () => {
  it('has no axe violations across variants, states, reserved label and RTL', async () => {
    const { container } = render(
      <div>
        <Link href='#default'>Default destination</Link>
        <Link href='#subtle' variant='subtle'>
          Subtle destination
        </Link>
        <Link href='#inline' variant='inline'>
          Inline destination
        </Link>
        <Link href='#current' active aria-current='page'>
          Current destination
        </Link>
        <Link href='#disabled' disabled>
          Unavailable destination
        </Link>
        <Link
          href='#sign-in'
          variant='compact'
          touchTarget
          reserveLabel='Sign in'
        />
        <span dir='rtl'>
          <Link href='#rtl'>اقرأ ملاحظات الإصدار الكاملة</Link>
        </span>
      </div>
    );
    await expectNoA11yViolations(container);
  });
});

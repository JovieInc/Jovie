import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { LogoLink } from './LogoLink';

describe('LogoLink', () => {
  it('uses the marketing mark size without changing the ordinary chrome default', () => {
    const view = render(<LogoLink variant='icon' logoMarkSize='marketing' />);
    const link = screen.getByRole('link', { name: 'Jovie' });
    expect(link.querySelector('[data-brand-mark-size]')).toHaveAttribute(
      'data-brand-mark-size',
      '28'
    );
    expect(link.querySelector('svg')).toHaveAttribute('width', '28');
    expect(link.querySelector('svg')).toHaveAttribute('height', '28');

    view.rerender(<LogoLink variant='icon' />);
    expect(link.querySelector('[data-brand-mark-size]')).toHaveAttribute(
      'data-brand-mark-size',
      '20'
    );
    expect(link.querySelector('svg')).toHaveAttribute('width', '20');
    expect(link.querySelector('svg')).toHaveAttribute('height', '20');
  });

  it('exposes the destination, label, and nested logo at the requested size', async () => {
    const { container } = render(
      <LogoLink
        href='/app'
        logoSize='lg'
        variant='icon'
        data-testid='app-logo'
      />
    );

    const link = screen.getByRole('link', { name: 'Jovie' });
    expect(link).toHaveAttribute('href', '/app');
    expect(link).toHaveClass('press');
    expect(link).toHaveAttribute('data-press-scale', 'none');
    expect(link).toHaveAttribute('data-testid', 'app-logo-link');
    expect(link.querySelector('svg')).toHaveAttribute('width', '32');
    expect(link.querySelector('svg')).toHaveAttribute('height', '32');
    await expectNoA11yViolations(container);
  });

  // The o in the name is the mark, so the link never shows both (JOV-17949).
  it.each(['word', 'wordAlt', 'full', 'fullAlt'] as const)(
    'shows the name alone for %s',
    variant => {
      render(<LogoLink variant={variant} />);
      const link = screen.getByRole('link', { name: 'Jovie' });
      expect(link.querySelectorAll('svg')).toHaveLength(1);
      expect(link.querySelectorAll('svg > path')).toHaveLength(5);
      expect(link.querySelector('[data-brand-mark-size]')).toBeNull();
      expect(link.textContent).toBe('');
    }
  );

  it('draws the shared folding wordmark when a header asks for it', () => {
    const { rerender } = render(<LogoLink collapsed={false} />);
    const name = screen
      .getByRole('link', { name: 'Jovie' })
      .querySelector('.jovie-wordmark');
    expect(name).not.toHaveAttribute('data-collapsed');
    rerender(<LogoLink collapsed />);
    expect(name).toHaveAttribute('data-collapsed', 'true');
  });

  it('shows the mark alone for the icon, with no name beside it', () => {
    render(<LogoLink variant='icon' />);
    const link = screen.getByRole('link', { name: 'Jovie' });
    expect(link.querySelectorAll('svg')).toHaveLength(1);
    expect(link.querySelector('[data-brand-mark-size]')).not.toBeNull();
    expect(link.querySelector('[data-wordmark-master]')).toBeNull();
  });
});

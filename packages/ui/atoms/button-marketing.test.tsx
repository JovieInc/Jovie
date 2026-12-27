import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Button } from './button';

it('keeps the marketing text contract at 32px visible inside a 44px target', () => {
  render(
    <Button variant='primary' size='marketing'>
      Join the waitlist
    </Button>
  );

  const btn = screen.getByRole('button', { name: 'Join the waitlist' });
  expect(btn).toHaveAttribute('data-size', 'marketing');
  expect(btn.className.split(' ')).toContain('h-auto');
  expect(btn.className.split(' ')).not.toContain('h-7');
  expect(btn.className).toContain('before:h-full');
  expect(btn.className).toContain('min-h-8');
  expect(btn.className).toContain('before:min-h-11');
  expect(btn.className).toContain('before:min-w-11');
  expect(btn.className).toContain('before:w-full');
  expect(btn.className).toContain('rounded-full');
  expect(btn.className).not.toMatch(/(?:^|\s)h-11(?:\s|$)/);
  expect(btn.className).not.toMatch(/(?:^|\s)h-8(?:\s|$)/);
});

it('gives both header actions the compact face and full touch target', () => {
  for (const variant of ['primary', 'ghost'] as const) {
    const { unmount } = render(
      <Button variant={variant} size='marketing-header'>
        Action
      </Button>
    );
    const button = screen.getByRole('button', { name: 'Action' });
    expect(button).toHaveClass('ui-marketing-action', 'press', 'rounded-full');
    expect(button).toHaveClass(
      'min-h-7',
      'px-3',
      'text-marketing-button',
      'leading-tight',
      'before:min-h-11'
    );
    expect(button).not.toHaveClass('min-h-8');
    unmount();
  }
});

it('sizes page actions independently of the header and legacy marketing alias', () => {
  render(<Button size='marketing-page'>Claim</Button>);
  expect(screen.getByRole('button', { name: 'Claim' })).toHaveClass(
    'ui-marketing-action',
    'min-h-8',
    'px-4',
    'text-marketing-button',
    'leading-none',
    'before:min-h-11'
  );
});

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Button } from './button';

describe('Button disabled state', () => {
  it('respects disabled state', () => {
    render(<Button disabled>Off</Button>);
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('keeps the label readable on the light primary fill', () => {
    render(<Button disabled>Save</Button>);
    const { className } = screen.getByRole('button', { name: 'Save' });
    // Grey text on the light fill disappears once the button dims to half.
    expect(className).toContain('aria-disabled:text-btn-primary-foreground');
    expect(className).not.toContain(
      'aria-disabled:text-(--color-text-disabled-token)'
    );
  });
});

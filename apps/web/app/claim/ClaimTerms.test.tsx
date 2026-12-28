import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ClaimTerms } from './ClaimTerms';

it('keeps the link in the sentence at the same line height', () => {
  render(<ClaimTerms checkout />);
  const link = screen.getByRole('link', { name: 'How it works' });
  // The 44px tap area sits over the line; as a height it pushed the line apart.
  expect(link).not.toHaveClass('min-h-11');
  expect(link).toHaveClass('relative', 'before:absolute');
});

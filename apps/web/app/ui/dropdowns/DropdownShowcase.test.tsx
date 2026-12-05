import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DropdownShowcase } from './DropdownShowcase';

describe('DropdownShowcase', () => {
  it('wraps the searchable menu field in a composite field', () => {
    render(<DropdownShowcase />);

    expect(
      screen
        .getByLabelText('Search Menu Items')
        .closest("[data-component='composite-field']")
    ).toHaveAttribute('data-surface', 'field');
  });
});

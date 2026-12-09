import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AdminContactStageBadge } from './admin-contact-table-shared';

describe('admin-contact-table-shared', () => {
  it('renders lifecycle stage labels', () => {
    render(<AdminContactStageBadge stage='suggested' />);
    expect(screen.getByText('Suggested')).toBeVisible();
  });
});

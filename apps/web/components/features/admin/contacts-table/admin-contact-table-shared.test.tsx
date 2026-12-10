import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AdminContactStageMark } from '../contacts/AdminContactStageMark';

describe('admin-contact-table-shared', () => {
  it('renders lifecycle stage labels', () => {
    render(<AdminContactStageMark stage='suggested' />);
    expect(screen.getByText('Suggested')).toBeVisible();
  });
});

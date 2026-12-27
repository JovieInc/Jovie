import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { RailProperty } from './RailProperty';

it('renders a measured zero', () => {
  render(<RailProperty property={{ label: 'Visits', value: 0 }} />);
  expect(screen.getByText('0')).toBeVisible();
});
it('uses the shared switch for a boolean editor', () => {
  render(
    <RailProperty
      property={{
        label: 'Enabled',
        value: true,
        editor: { kind: 'switch', save: async () => {} },
      }}
    />
  );
  expect(screen.getByRole('switch', { name: 'Enabled' })).toBeChecked();
});

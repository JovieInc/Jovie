import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { VirtualLabel } from './VirtualLabel';

it('reads as part of the name, not a verification badge', () => {
  render(
    <h1>
      Chloe <VirtualLabel />
    </h1>
  );
  expect(screen.getByRole('heading')).toHaveAccessibleName('Chloe Virtual');
  expect(screen.queryByRole('img')).toBeNull();
});

import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ReleaseCovers } from './ReleaseCovers';

it('shows three decorative covers without fetching artwork', () => {
  const { container } = render(<ReleaseCovers />);
  expect(container.querySelectorAll('[data-artwork-fallback]')).toHaveLength(3);
  expect(container.querySelector('img')).toBeNull();
  expect(container.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(3);
});

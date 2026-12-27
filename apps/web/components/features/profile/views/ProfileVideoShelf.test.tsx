import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { sampleVideos } from './artist-video-fixtures';
import { ProfileVideoShelf } from './ProfileVideoShelf';

it('omits an empty shelf and keeps keyboard order after an image fails', async () => {
  const user = userEvent.setup();
  const { container, rerender } = render(<ProfileVideoShelf videos={[]} />);
  expect(container).toBeEmptyDOMElement();
  rerender(<ProfileVideoShelf videos={sampleVideos(2)} />);
  expect(screen.getByRole('heading', { name: 'Videos' })).toBeVisible();
  const links = screen.getAllByRole('link');
  fireEvent.error(links[0].querySelector('img')!);
  expect(links[0].querySelector('img')).toBeNull();
  expect(links[0]).toHaveAccessibleName(/Ferry Lights.*YouTube/);
  expect(links[0]).toHaveAttribute(
    'href',
    'https://www.youtube.com/watch?v=sea00000000'
  );
  expect(links[0]).toHaveTextContent('Dec 7, 2026');
  await user.tab();
  expect(links[0]).toHaveFocus();
  await user.tab();
  expect(links[1]).toHaveFocus();
});

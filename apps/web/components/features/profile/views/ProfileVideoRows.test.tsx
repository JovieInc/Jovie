import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { sampleVideos } from './artist-video-fixtures';
import { ProfileVideoRows } from './ProfileVideoRows';

it.each([0, 1, 2, 50, 200])('keeps all %i rows', count => {
  const { container } = render(
    <ProfileVideoRows videos={sampleVideos(count)} />
  );
  expect(container.querySelectorAll('a')).toHaveLength(count);
  if (!count) expect(container).toBeEmptyDOMElement();
});

it('keeps the title, date and duration when the picture fails', () => {
  const videos = sampleVideos(4);
  const { container } = render(<ProfileVideoRows videos={videos} />);
  fireEvent.error(container.querySelector('img')!);
  expect(container.querySelectorAll('img')).toHaveLength(3);
  for (const video of videos) {
    expect(screen.getByText(video.title)).toHaveAttribute('dir', 'auto');
  }
  expect(screen.getByText('1:02:03')).toBeVisible();
  expect(screen.getAllByText('Dec 7, 2026')).toHaveLength(4);
  expect(screen.getAllByRole('link', { name: /YouTube/ })).toHaveLength(4);
});

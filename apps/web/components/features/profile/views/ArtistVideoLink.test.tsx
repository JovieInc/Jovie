import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ArtistVideoLink } from './ArtistVideoLink';
import { sampleVideos } from './artist-video-fixtures';

const [video] = sampleVideos(1);

it.each(['row', 'shelf'] as const)('opens the video from a %s', layout => {
  render(<ArtistVideoLink video={video} layout={layout} />);
  const link = screen.getByRole('link', { name: /Ferry Lights.*YouTube/ });
  expect(link).toHaveAttribute(
    'href',
    'https://www.youtube.com/watch?v=sea00000000'
  );
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});

it('shows only what is known about a video', () => {
  const { container } = render(
    <ArtistVideoLink
      video={{
        ...video,
        thumbnail: null,
        durationSeconds: null,
        publishedAt: null,
      }}
      layout='row'
    />
  );
  expect(container.querySelector('img, time')).toBeNull();
  expect(screen.getByText('Ferry Lights')).toBeVisible();
});

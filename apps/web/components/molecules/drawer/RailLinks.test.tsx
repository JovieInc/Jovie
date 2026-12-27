import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ListRow, RailMedia } from './RailLinks';

it('exposes a named link and a separate row menu', () => {
  render(
    <ListRow
      row={{
        label: 'Spotify',
        provider: 'spotify',
        url: 'https://example.com/music',
      }}
    />
  );
  expect(screen.getByRole('link', { name: /Spotify/ })).toHaveAttribute(
    'href',
    'https://example.com/music'
  );
  expect(
    screen.getByRole('button', { name: /Spotify actions/i })
  ).toBeInTheDocument();
});

it('offers accessible service actions by keyboard', async () => {
  const user = userEvent.setup();
  const { container } = render(
    <ListRow
      row={{
        label: 'Spotify',
        provider: 'spotify',
        url: 'https://example.com/music',
      }}
    />
  );
  await expectNoA11yViolations(container);
  screen.getByRole('button').focus();
  await user.keyboard('{Enter}');
  expect(
    await screen.findByRole('menuitem', { name: /Copy Link/i })
  ).toBeVisible();
});

it('keeps audio controls and indexed viewer actions inside the rail', async () => {
  const user = userEvent.setup();
  const open = vi.fn();
  const onToggle = vi.fn();
  const { rerender } = render(
    <RailMedia
      section={{ kind: 'media', entries: [{ label: 'Artwork', open }] }}
    />
  );
  await user.click(screen.getByRole('button', { name: 'Artwork' }));
  expect(open).toHaveBeenCalledOnce();
  rerender(
    <RailMedia
      section={{
        kind: 'media',
        audio: {
          isPlaying: false,
          currentTime: 0,
          duration: 180,
          onToggle,
          onSeek: vi.fn(),
        },
      }}
    />
  );
  await user.click(screen.getByRole('button', { name: 'Play' }));
  expect(onToggle).toHaveBeenCalledOnce();
  expect(screen.getByRole('slider')).toBeVisible();
  rerender(
    <RailMedia
      section={{ kind: 'rows', counts: [{ label: 'Visits', value: 0 }] }}
    />
  );
  expect(screen.getByText('0')).toBeVisible();
  expect(screen.queryByRole('link')).toBeNull();
});

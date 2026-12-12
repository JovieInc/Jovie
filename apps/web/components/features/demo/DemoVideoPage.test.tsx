import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DemoVideoPage } from './DemoVideoPage';

vi.mock('./DemoVideoPlayer', () => ({
  DemoVideoPlayer: () => <div data-testid='demo-video-player' />,
}));

describe('DemoVideoPage', () => {
  it('sends "Try it free" into the /start flow', () => {
    render(<DemoVideoPage />);
    expect(screen.getByRole('link', { name: 'Try it free' })).toHaveAttribute(
      'href',
      '/start'
    );
  });
});

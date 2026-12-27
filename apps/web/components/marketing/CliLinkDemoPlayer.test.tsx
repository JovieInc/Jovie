import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CliLinkDemoPlayer } from './CliLinkDemoPlayer';

describe('CliLinkDemoPlayer', () => {
  it('plays the demo on demand without autoplay', () => {
    const play = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play);

    render(<CliLinkDemoPlayer />);

    const video = screen.getByLabelText(/Jovie Link Terminal Demo/i);
    expect(video).not.toHaveAttribute('autoplay');
    expect(video).toHaveAttribute('preload', 'none');
    expect(video).toHaveAttribute('poster', '/cli/jovie-link-demo-poster.jpg');

    expect(screen.getByTestId('cli-link-demo-play')).toHaveAttribute(
      'data-size',
      'marketing-page'
    );
    fireEvent.click(screen.getByTestId('cli-link-demo-play'));
    expect(play).toHaveBeenCalled();
  });
});

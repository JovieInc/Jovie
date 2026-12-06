import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  HomeProfileShowcase,
  HomeProfileShowcaseSurface,
} from './HomeProfileShowcase';

const { captureSurface } = vi.hoisted(() => ({ captureSurface: vi.fn() }));
vi.mock('../profile/templates/ProfileCompactSurface', () => ({
  ProfileCompactSurface: (props: Record<string, unknown>) => {
    captureSurface(props);
    return <div data-testid='mounted-preview' />;
  },
}));

it('keeps the real mock-home subject in an inert preview instead of enabling fan capture', () => {
  render(<HomeProfileShowcase stateId='mock-home' overlayMode='hidden' />);

  expect(screen.getByTestId('mounted-preview')).toBeInTheDocument();
  expect(screen.getByTestId('homepage-phone-state-mock-home')).toHaveAttribute(
    'aria-hidden',
    'true'
  );
  expect(screen.getByTestId('homepage-phone-state-mock-home')).toHaveAttribute(
    'inert'
  );
  expect(captureSurface).toHaveBeenCalledWith(
    expect.objectContaining({
      renderMode: 'preview',
      presentation: 'embedded',
      artist: expect.objectContaining({
        name: 'Tim White',
        handle: 'tim',
      }),
      latestRelease: expect.objectContaining({ title: 'Take Me Over' }),
    })
  );
});

it('rounds reference captures while keeping the preview inert', () => {
  render(
    <HomeProfileShowcase stateId='mock-home' referenceImageSrc='/preview.png' />
  );

  const image = screen.getByAltText('Tim White mock home review');
  expect(image).toHaveClass('marketing-rounded-frame');
  expect(image).toHaveAttribute('width', '853');
  expect(screen.getByTestId('homepage-phone-state-mock-home')).toHaveAttribute(
    'inert'
  );
  expect(screen.queryByTestId('mounted-preview')).not.toBeInTheDocument();
});

it('exports the bare fixture surface for host frames such as MarketingDevice', () => {
  captureSurface.mockClear();
  const { container } = render(
    <HomeProfileShowcaseSurface
      stateId='tips-open'
      hideJovieBranding
      hideMoreMenu
    />
  );

  // No phone frame or inert wrapper: the host frame owns both.
  expect(container.querySelector('.homepage-phone-frame')).toBeNull();
  expect(container.firstElementChild).toHaveClass(
    'homepage-showcase-surface',
    'absolute',
    'inset-0'
  );
  expect(captureSurface).toHaveBeenCalledWith(
    expect.objectContaining({
      renderMode: 'preview',
      presentation: 'embedded',
      hideJovieBranding: true,
      hideMoreMenu: true,
    })
  );
});

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import { PhotoCullFixtureView } from './PhotoCullFixtureView';

beforeEach(() => push.mockReset());

function expectFixtureImage() {
  const image = screen.getByRole('img', { name: 'Synthetic landscape 1' });
  expect(
    new URL(image.getAttribute('src')!, window.location.href).pathname
  ).toBe('/img/demo-artists/ivo-lindqvist/first-frost.webp');
}

describe('PhotoCullFixtureView', () => {
  it('opens only the mapped synthetic image set and never renders source paths', () => {
    const { container } = render(<PhotoCullFixtureView />);

    expect(screen.getByTestId('media-canvas-viewer')).toHaveAccessibleName(
      'Synthetic landscape 1 (1 of 6)'
    );
    expectFixtureImage();
    expect(
      screen.getByRole('region', { name: 'Media Thumbnails' })
    ).toHaveAttribute('data-filmstrip-placement', 'bottom');
    expect(container.textContent).not.toContain('synthetic://');
    expect(screen.getByText('Synthetic fixture · Photo 1')).toBeVisible();
  });

  it('does not resolve manifest source paths as image sources', () => {
    const manifest = {
      schema: 'jovie.cull.v1',
      photos: [
        {
          id: 'fixture-photo-01',
          source_path: '/private/customer/camera-roll/photo.jpg',
          created: '2026-11-05T10:18:00.000Z',
          width: 640,
          height: 640,
          score: 91.2,
          tier: 'keeper',
          signals: {
            sharpness: 0.91,
            exposure: 0.83,
            noise: 0.89,
            composition: 0.88,
            structure: 0.84,
            faces: 0,
            face_sharp: 0,
          },
          duplicate_of: null,
          group_id: null,
          reasons: [],
          user_decision: null,
        },
      ],
    };

    const { container } = render(<PhotoCullFixtureView manifest={manifest} />);

    expectFixtureImage();
    expect(container.textContent).not.toContain('/private/customer');
  });

  it('shows an empty state for a valid empty manifest', () => {
    render(
      <PhotoCullFixtureView
        manifest={{ schema: 'jovie.cull.v1', photos: [] }}
      />
    );

    expect(
      screen.getByRole('heading', { name: 'No photos to review' })
    ).toBeVisible();
  });

  it('shows a recovery state for a malformed manifest', () => {
    render(<PhotoCullFixtureView manifest={{ schema: 'wrong', photos: [] }} />);

    expect(
      screen.getByRole('heading', { name: 'This photo set is not valid' })
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Work' }));
    expect(push).toHaveBeenCalledWith('/app/library');
  });

  it('does not show an unmapped manifest id as a loaded image', () => {
    const manifest = {
      schema: 'jovie.cull.v1',
      photos: [
        {
          id: 'unmapped-photo',
          source_path: 'synthetic://unmapped',
          created: '2026-11-05T10:18:00.000Z',
          width: 640,
          height: 640,
          score: 91.2,
          tier: 'keeper',
          signals: {
            sharpness: 0.91,
            exposure: 0.83,
            noise: 0.89,
            composition: 0.88,
            structure: 0.84,
            faces: 0,
            face_sharp: 0,
          },
          duplicate_of: null,
          group_id: null,
          reasons: [],
          user_decision: null,
        },
      ],
    };

    const { container } = render(<PhotoCullFixtureView manifest={manifest} />);

    expect(
      screen.getByRole('heading', {
        name: 'A photo is not linked to this fixture',
      })
    ).toBeVisible();
    expect(container.querySelector('img')).toBeNull();
  });
});

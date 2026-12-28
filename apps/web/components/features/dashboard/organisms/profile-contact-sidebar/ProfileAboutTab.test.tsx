import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { PressPhoto } from '@/types/press-photos';
import { ProfileAboutTab } from './ProfileAboutTab';

vi.mock('@/components/hooks/useAvatarUpload', () => ({
  useAvatarUpload: ({
    onError,
  }: {
    readonly onError?: (message: string) => void;
  }) => ({
    handleFileUpload: vi.fn(async () => {
      onError?.('Upload failed. Please try again.');
    }),
    isUploading: false,
    previewUrl: null,
    uploadProgress: null,
  }),
}));

vi.mock('@/components/molecules/GenrePicker', () => ({
  GenrePicker: ({ trigger }: { trigger: React.ReactNode }) => (
    <div data-testid='genre-picker'>{trigger}</div>
  ),
}));

vi.mock('@/components/molecules/LocationPicker', () => ({
  LocationPicker: ({ trigger }: { trigger: React.ReactNode }) => (
    <div data-testid='location-picker'>{trigger}</div>
  ),
}));

vi.mock('@/components/molecules/drawer', () => ({
  DrawerSection: ({
    title,
    children,
  }: {
    title?: string;
    children: React.ReactNode;
  }) => (
    <div>
      {title ? <span>{title}</span> : null}
      {children}
    </div>
  ),
  DrawerAsyncToggle: ({ label }: { label: string }) => (
    <div data-testid='async-toggle'>{label}</div>
  ),
  DrawerSectionHeading: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));

vi.mock('next/image', () => ({
  default: ({
    alt,
    fill: _fill,
    ...props
  }: {
    alt: string;
    fill?: boolean;
    [key: string]: unknown;
  }) => <img alt={alt} {...props} />,
}));

const failedPhoto: PressPhoto = {
  id: 'failed-1',
  blobUrl: 'https://example.com/failed.jpg',
  smallUrl: 'https://example.com/failed-sm.jpg',
  mediumUrl: null,
  largeUrl: null,
  originalFilename: 'failed.jpg',
  width: 400,
  height: 500,
  status: 'failed',
  sourcePlatform: 'spotify',
  sortOrder: 0,
};

const baseProps = {
  bio: 'I make beats.',
  genres: ['hip-hop', 'electronic'],
  location: 'Los Angeles, CA',
  hometown: 'Chicago, IL',
  activeSinceYear: 2015,
  allowPhotoDownloads: true,
  showOldReleases: false,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ProfileAboutTab (colocated cert)', () => {
  it('has no axe violations in ready, error, and RTL frames', async () => {
    const { container, rerender } = render(
      <ProfileAboutTab
        {...baseProps}
        onBioChange={vi.fn()}
        onPressPhotoUpload={vi.fn(async () => failedPhoto)}
      />
    );
    await expectNoA11yViolations(container);

    rerender(
      <ProfileAboutTab
        {...baseProps}
        pressPhotos={[failedPhoto]}
        onPressPhotoDelete={vi.fn(async () => undefined)}
      />
    );
    await screen.findByText('failed');
    await expectNoA11yViolations(container);

    rerender(
      <div dir='rtl' className='w-40'>
        <ProfileAboutTab {...baseProps} onBioChange={vi.fn()} />
      </div>
    );
    await expectNoA11yViolations(container);
  });

  it('renders an unpublished portrait without approval instructions when approval is unavailable', async () => {
    const { container } = render(
      <ProfileAboutTab
        {...baseProps}
        pressPhotos={[{ ...failedPhoto, status: 'draft' }]}
      />
    );

    const image = screen.getByRole('img', { name: 'failed.jpg' });
    expect(image.closest('figure')).toContainElement(
      screen.getByText('Hidden from public profile')
    );
    expect(screen.queryByRole('button', { name: /approve/i })).toBeNull();
    expect(screen.queryByText(/approve the ones you want/i)).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('retains typed bio draft through rerender before blur', async () => {
    const user = userEvent.setup();
    const onBioChange = vi.fn();
    const { rerender } = render(
      <ProfileAboutTab
        {...baseProps}
        bio='Old bio'
        onBioChange={onBioChange}
        allowPhotoDownloads={true}
      />
    );

    await user.click(screen.getByRole('button', { name: /^Edit Bio:/ }));
    const textarea = screen.getByRole('textbox', { name: 'Bio' });
    // The CompositeField frame owns the radius-following focus ring.
    expect(
      textarea.closest('[data-component="composite-field"]')
    ).toHaveAttribute('data-surface', 'shell');
    await user.clear(textarea);
    await user.type(textarea, 'Kept draft');

    rerender(
      <ProfileAboutTab
        {...baseProps}
        bio='Old bio'
        onBioChange={onBioChange}
        allowPhotoDownloads={false}
      />
    );

    expect(textarea).toHaveValue('Kept draft');
    expect(textarea).toHaveFocus();
    expect(onBioChange).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    expect(onBioChange).not.toHaveBeenCalled();
    expect(screen.getByText('Old bio')).toBeInTheDocument();
  });

  it('opens the press-photo file picker from the add control', async () => {
    const user = userEvent.setup();
    render(
      <ProfileAboutTab
        {...baseProps}
        onPressPhotoUpload={vi.fn(async () => failedPhoto)}
      />
    );

    const fileInput = screen.getByLabelText(
      'Choose Press Photo File'
    ) as HTMLInputElement;
    const clickSpy = vi.spyOn(fileInput, 'click');

    await user.click(screen.getByRole('button', { name: /^Add photo/ }));
    expect(clickSpy).toHaveBeenCalled();
  });

  it('surfaces a failed press-photo upload in the error token', async () => {
    render(
      <ProfileAboutTab
        {...baseProps}
        onPressPhotoUpload={vi.fn(async () => {
          throw new Error('upload failed');
        })}
      />
    );

    const input = screen.getByLabelText(
      'Choose Press Photo File'
    ) as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'press.png', { type: 'image/png' })] },
    });

    const error = await screen.findByText('Upload failed. Please try again.');
    expect(error).toHaveClass('text-error');
  });

  describe('bio written from the songs', () => {
    const songBio =
      'Low Harbour’s records include Tin Weather and Night Bus Home.';

    it('shows it, says who wrote it, and saves only a real change', async () => {
      const user = userEvent.setup();
      const onBioChange = vi.fn();
      render(
        <ProfileAboutTab
          {...baseProps}
          bio={null}
          songBio={songBio}
          onBioChange={onBioChange}
        />
      );
      expect(
        screen.getByText(/Jovie wrote this from your songs/)
      ).toBeVisible();

      await user.click(screen.getByRole('button', { name: /Edit Bio/ }));
      const field = screen.getByRole('textbox', { name: 'Bio' });
      expect(field).toHaveValue(songBio);
      fireEvent.blur(field);
      expect(onBioChange).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: /Edit Bio/ }));
      fireEvent.change(screen.getByRole('textbox', { name: 'Bio' }), {
        target: { value: 'We are Low Harbour.' },
      });
      fireEvent.blur(screen.getByRole('textbox', { name: 'Bio' }));
      expect(onBioChange).toHaveBeenCalledWith('We are Low Harbour.');
    });

    it('never stands in for the artist’s own bio', () => {
      render(
        <ProfileAboutTab
          {...baseProps}
          songBio={songBio}
          onBioChange={vi.fn()}
        />
      );
      expect(screen.getByText('I make beats.')).toBeVisible();
      expect(screen.queryByText(songBio)).toBeNull();
      expect(screen.queryByText(/Jovie wrote this/)).toBeNull();
    });
  });
});

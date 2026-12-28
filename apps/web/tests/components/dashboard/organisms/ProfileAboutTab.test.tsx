import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ProfileAboutTab } from '@/features/dashboard/organisms/profile-contact-sidebar/ProfileAboutTab';
import type { PressPhoto } from '@/types/press-photos';

vi.mock('@/app/app/(shell)/dashboard/actions/creator-profile', () => ({
  updateAllowProfilePhotoDownloads: vi.fn(),
  updateShowOldReleases: vi.fn(),
}));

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

vi.mock('@/components/molecules/drawer', async importOriginal => ({
  // The bio edits in the real shared field, so its behaviour is tested here.
  DrawerEditableTextField: (
    await importOriginal<typeof import('@/components/molecules/drawer')>()
  ).DrawerEditableTextField,
  DrawerSection: ({
    title,
    children,
  }: {
    title: string;
    children: React.ReactNode;
  }) => (
    <div>
      <span>{title}</span>
      {children}
    </div>
  ),
  DrawerAsyncToggle: ({
    label,
    ariaLabel,
    checked,
    onToggle,
  }: {
    label: string;
    ariaLabel: string;
    checked: boolean;
    onToggle: (value: boolean) => Promise<void>;
  }) => (
    <button
      type='button'
      role='switch'
      aria-label={ariaLabel}
      aria-checked={checked}
      onClick={() => onToggle(!checked)}
    >
      {label}
    </button>
  ),
  DrawerSectionHeading: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));

const baseProps = {
  bio: 'I make beats.',
  genres: ['hip-hop', 'electronic'],
  location: 'Los Angeles, CA',
  hometown: 'Chicago, IL',
  activeSinceYear: 2015,
  allowPhotoDownloads: true,
  showOldReleases: false,
};

function readWebSource(sourcePath: string): string {
  const webRoot = process.cwd().endsWith('/apps/web')
    ? process.cwd()
    : resolve(process.cwd(), 'apps/web');
  return readFileSync(resolve(webRoot, sourcePath), 'utf8');
}

describe('ProfileAboutTab', () => {
  it('keeps read-only profile inspection free of owner settings mutations', () => {
    render(<ProfileAboutTab {...baseProps} />);

    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(
      screen.queryByText('Settings', { exact: true })
    ).not.toBeInTheDocument();
  });

  it('uses only the settings mutation capability supplied by the owning caller', async () => {
    const user = userEvent.setup();
    const settingsActions = {
      onAllowPhotoDownloadsChange: vi.fn().mockResolvedValue(undefined),
      onShowOldReleasesChange: vi.fn().mockResolvedValue(undefined),
    };
    render(
      <ProfileAboutTab {...baseProps} settingsActions={settingsActions} />
    );

    await user.click(
      screen.getByRole('switch', {
        name: 'Allow profile photo downloads on public pages',
      })
    );
    await user.click(
      screen.getByRole('switch', {
        name: 'Keep showing releases older than 90 days on your public profile',
      })
    );

    expect(
      settingsActions.onAllowPhotoDownloadsChange
    ).toHaveBeenCalledExactlyOnceWith(false);
    expect(
      settingsActions.onShowOldReleasesChange
    ).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('keeps draft portraits unaltered and their status outside the image without promising an unavailable approval', () => {
    const draft: PressPhoto = {
      id: 'draft-photo',
      blobUrl: 'https://example.com/portrait.jpg',
      smallUrl: null,
      mediumUrl: null,
      largeUrl: null,
      originalFilename: 'Artist portrait',
      width: 800,
      height: 1000,
      status: 'draft',
      sourcePlatform: 'spotify',
      sortOrder: 0,
    };
    render(
      <ProfileAboutTab
        {...baseProps}
        pressPhotos={[draft]}
        onPressPhotoDelete={vi.fn()}
      />
    );

    const image = screen.getByRole('img', { name: 'Artist portrait' });
    const media = image.parentElement!;
    expect(image.className).not.toMatch(/opacity-|saturate-|grayscale/);
    expect(media).not.toContainElement(
      screen.getByText('Hidden from public profile')
    );
    expect(media).not.toContainElement(
      screen.getByRole('button', { name: 'Delete Imported Photo' })
    );
    expect(
      screen.queryByText(/Approve the ones you want/)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Approve/ })
    ).not.toBeInTheDocument();
  });

  describe('read-only mode', () => {
    it('displays bio, location, hometown, activeSinceYear, and genres', () => {
      render(<ProfileAboutTab {...baseProps} />);

      expect(screen.getByText('I make beats.')).toBeInTheDocument();
      expect(screen.getByText('Los Angeles, CA')).toBeInTheDocument();
      expect(screen.getByText('Chicago, IL')).toBeInTheDocument();
      expect(
        within(screen.getByTestId('active-since')).getByText('2015')
      ).toBeInTheDocument();
      expect(screen.getByText('hip-hop')).toBeInTheDocument();
      expect(screen.getByText('electronic')).toBeInTheDocument();
    });
  });

  describe('empty state read-only', () => {
    it('shows "No bio yet" placeholder when bio is null', () => {
      render(
        <ProfileAboutTab
          {...baseProps}
          bio={null}
          genres={null}
          location={null}
          hometown={null}
          activeSinceYear={null}
        />
      );

      expect(screen.getByText(/No bio yet/)).toBeInTheDocument();
    });

    it('hides the location section when no metadata and not editable', () => {
      render(
        <ProfileAboutTab
          {...baseProps}
          location={null}
          hometown={null}
          activeSinceYear={null}
        />
      );

      expect(screen.queryByText('Location')).not.toBeInTheDocument();
    });
  });

  describe('editable mode', () => {
    it('shows "Click to add a bio..." placeholder when bio is null', () => {
      render(
        <ProfileAboutTab
          {...baseProps}
          bio={null}
          location={null}
          hometown={null}
          activeSinceYear={null}
          genres={null}
          onBioChange={vi.fn()}
          onLocationChange={vi.fn()}
          onHometownChange={vi.fn()}
          onGenresChange={vi.fn()}
        />
      );

      expect(screen.getByText('Click to add a bio...')).toBeInTheDocument();
    });

    it('shows add buttons for location, hometown, and genres when empty', () => {
      render(
        <ProfileAboutTab
          {...baseProps}
          location={null}
          hometown={null}
          genres={null}
          activeSinceYear={null}
          onBioChange={vi.fn()}
          onLocationChange={vi.fn()}
          onHometownChange={vi.fn()}
          onGenresChange={vi.fn()}
        />
      );

      expect(screen.getByText('Add your location')).toBeInTheDocument();
      expect(screen.getByText('Add your hometown')).toBeInTheDocument();
      expect(screen.getByText('Add genres')).toBeInTheDocument();
    });

    it('shows location section even when no metadata', () => {
      render(
        <ProfileAboutTab
          {...baseProps}
          location={null}
          hometown={null}
          activeSinceYear={null}
          onLocationChange={vi.fn()}
        />
      );

      expect(screen.getByText('Location')).toBeInTheDocument();
    });
  });

  describe('bio editing', () => {
    it('includes the visible bio in the edit button name and labels the input', async () => {
      const user = userEvent.setup();

      render(
        <ProfileAboutTab {...baseProps} bio='Old bio' onBioChange={vi.fn()} />
      );

      await user.click(
        screen.getByRole('button', { name: /^Edit Bio:\s*Old bio$/ })
      );

      expect(screen.getByRole('textbox', { name: 'Edit Bio' })).toHaveValue(
        'Old bio'
      );
    });

    it('enters edit mode on click, saves on blur', async () => {
      const user = userEvent.setup();
      const onBioChange = vi.fn();

      render(
        <ProfileAboutTab
          {...baseProps}
          bio='Old bio'
          onBioChange={onBioChange}
        />
      );

      await user.click(screen.getByText('Old bio'));

      const textarea = screen.getByRole('textbox');
      expect(textarea).toBeInTheDocument();

      await user.clear(textarea);
      await user.type(textarea, 'New bio');
      await user.tab(); // blur

      expect(onBioChange).toHaveBeenCalledWith('New bio');
    });

    it('cancels editing on Escape', async () => {
      const user = userEvent.setup();
      const onBioChange = vi.fn();

      render(
        <ProfileAboutTab
          {...baseProps}
          bio='Original'
          onBioChange={onBioChange}
        />
      );

      await user.click(screen.getByText('Original'));
      const textarea = screen.getByRole('textbox');
      await user.type(textarea, ' extra');
      await user.keyboard('{Escape}');

      expect(onBioChange).not.toHaveBeenCalled();
      expect(screen.getByText('Original')).toBeInTheDocument();
    });
  });

  describe('genre removal', () => {
    it('calls onGenresChange with the genre filtered out', async () => {
      const user = userEvent.setup();
      const onGenresChange = vi.fn();

      render(
        <ProfileAboutTab
          {...baseProps}
          genres={['hip-hop', 'electronic']}
          onGenresChange={onGenresChange}
        />
      );

      await user.click(screen.getByLabelText('Remove hip-hop'));

      expect(onGenresChange).toHaveBeenCalledWith(['electronic']);
    });
  });

  it('renders a failed press-photo upload in the canonical error token', async () => {
    const { container } = render(
      <ProfileAboutTab
        {...baseProps}
        onPressPhotoUpload={vi.fn(async () => {
          throw new Error('upload failed');
        })}
      />
    );

    const input =
      container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();
    fireEvent.change(input!, {
      target: { files: [new File(['x'], 'press.png', { type: 'image/png' })] },
    });

    const error = await screen.findByText('Upload failed. Please try again.');
    expect(error).toHaveClass('text-error');
    expect(error).not.toHaveClass('text-danger');
  });

  it('imports LINEAR_SURFACE from the canonical token module', () => {
    const source = readWebSource(
      'components/features/dashboard/organisms/profile-contact-sidebar/ProfileAboutTab.tsx'
    );
    expect(source).toContain('@/components/tokens/linear-surface');
    expect(source).not.toContain("dashboard/tokens'");
  });
});

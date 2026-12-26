import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { avatarBindings } from '@/tests/utils/avatar-bindings';
import type { Artist } from '@/types/db';
import { SettingsProfileSection } from './SettingsProfileSection';

const { flushSaveMock, saveProfileMock, toastErrorMock } = vi.hoisted(() => ({
  flushSaveMock: vi.fn(),
  saveProfileMock: vi.fn(),
  toastErrorMock: vi.fn(),
}));

vi.mock('./useSettingsProfile', () => ({
  useSettingsProfile: () => {
    const [formData, setFormData] = useState({
      displayName: 'Ada',
      username: 'ada',
      bio: 'Original bio',
      location: '',
      hometown: '',
      careerHighlights: '',
      targetPlaylists: '',
    });
    return {
      formData,
      setFormData,
      profileSaveStatus: { saving: false, success: null, error: null },
      setProfileSaveStatus: vi.fn(),
      handleAvatarUpload: vi.fn(),
      saveProfile: saveProfileMock,
      flushSave: flushSaveMock,
    };
  },
}));

vi.mock('@/components/organisms/AvatarUploadable', () => ({
  AvatarUploadable: () => <div data-testid='avatar' />,
}));

vi.mock('@/components/feedback', () => ({
  toast: { success: vi.fn(), error: toastErrorMock },
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('SettingsProfileSection', () => {
  it('asks for the name on the profile', () => {
    render(
      <SettingsProfileSection
        artist={
          { name: 'Ada', handle: 'ada', image_url: null } as unknown as Artist
        }
        onRefresh={vi.fn()}
      />
    );

    expect(screen.getByLabelText('Display name')).toHaveAttribute(
      'placeholder',
      'The name on your profile'
    );
  });

  it('keeps its loading-skeleton panel name instead of repeating the page title', () => {
    render(
      <SettingsProfileSection
        artist={
          { name: 'Ada', handle: 'ada', image_url: null } as unknown as Artist
        }
        onRefresh={vi.fn()}
      />
    );

    expect(
      screen.getByRole('heading', { name: 'Identity' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Profile' })
    ).not.toBeInTheDocument();
  });
});

const artist = {
  id: 'profile-1',
  owner_user_id: 'user-1',
  handle: 'ada',
  name: 'Ada',
  image_url: undefined,
  published: true,
} as Artist;

describe('SettingsProfileSection behaviour', () => {
  it('keeps typed text, saves on change and flushes on blur', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <SettingsProfileSection artist={artist} onRefresh={vi.fn()} />
    );
    const name = screen.getByLabelText('Display name');
    await user.clear(name);
    await user.type(name, 'Ada L');
    rerender(<SettingsProfileSection artist={artist} onRefresh={vi.fn()} />);
    expect(screen.getByLabelText('Display name')).toHaveValue('Ada L');
    expect(saveProfileMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ displayName: 'Ada L' })
    );
    expect(saveProfileMock.mock.lastCall?.[0]).not.toHaveProperty('bio');
    await user.tab();
    expect(flushSaveMock).toHaveBeenCalled();
    expect(screen.getByLabelText('Display name')).toHaveValue('Ada L');
  });

  it('shows compact drawer values with one photo action and commits multiline bio on blur', async () => {
    const user = userEvent.setup();
    render(
      <SettingsProfileSection
        artist={artist}
        presentation='drawer'
        onRefresh={vi.fn()}
      />
    );
    expect(screen.getByText('Profile Details', { exact: true })).toBeVisible();
    expect(
      screen.queryByLabelText('Career highlights')
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByTestId('avatar')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change Photo' })).toBeVisible();
    expect(screen.getByLabelText('Choose Profile Photo File')).toHaveAttribute(
      'type',
      'file'
    );
    await user.click(screen.getByRole('button', { name: /^Edit Bio:/ }));
    const bio = screen.getByRole('textbox', { name: 'Edit Bio' });
    expect(bio.tagName).toBe('TEXTAREA');
    expect(bio).toHaveAttribute('maxlength', '512');
    await user.clear(bio);
    await user.type(bio, 'First line{Enter}Second line');
    expect(bio).toHaveValue('First line\nSecond line');
    expect(saveProfileMock).not.toHaveBeenCalled();
    await user.tab();
    expect(saveProfileMock).toHaveBeenCalledOnce();
    expect(saveProfileMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ bio: 'First line\nSecond line' })
    );
    expect(flushSaveMock).toHaveBeenCalledOnce();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('commits a name with Enter and cancels a username edit with Escape', async () => {
    const user = userEvent.setup();
    render(
      <SettingsProfileSection
        artist={artist}
        presentation='drawer'
        onRefresh={vi.fn()}
      />
    );
    screen.getByRole('button', { name: /^Edit Display Name:/ }).focus();
    await user.keyboard('{Enter}');
    const name = screen.getByRole('textbox', { name: 'Edit Display Name' });
    await user.clear(name);
    await user.type(name, 'Ada Lovelace');
    expect(saveProfileMock).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(saveProfileMock).toHaveBeenCalledOnce();
    expect(saveProfileMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ displayName: 'Ada Lovelace', username: 'ada' })
    );
    expect(
      screen.getByRole('button', { name: /^Edit Display Name:.*Ada Lovelace/ })
    ).toHaveFocus();

    await user.click(screen.getByRole('button', { name: /^Edit Username:/ }));
    const username = screen.getByRole('textbox', { name: 'Edit Username' });
    await user.clear(username);
    await user.type(username, 'not-my-username');
    await user.keyboard('{Escape}');
    expect(saveProfileMock).toHaveBeenCalledOnce();
    expect(flushSaveMock).toHaveBeenCalledOnce();
    expect(
      screen.getByRole('button', { name: /^Edit Username:.*ada$/ })
    ).toHaveFocus();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it.each(['Display Name', 'Username'])(
    'rejects an empty %s without saving or losing the previous value',
    async label => {
      const user = userEvent.setup();
      render(
        <SettingsProfileSection
          artist={artist}
          presentation='drawer'
          onRefresh={vi.fn()}
        />
      );
      const trigger = screen.getByRole('button', {
        name: new RegExp(`^Edit ${label}:`),
      });
      const originalText = trigger.textContent;
      await user.click(trigger);
      await user.clear(screen.getByRole('textbox', { name: `Edit ${label}` }));
      await user.keyboard('{Enter}');
      expect(saveProfileMock).not.toHaveBeenCalled();
      expect(flushSaveMock).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(
        `${label} is required`
      );
      const draft = screen.getByRole('textbox', { name: `Edit ${label}` });
      expect(draft).toHaveValue('');
      expect(draft).toHaveAccessibleDescription(
        new RegExp(`${label} is required`)
      );
      expect(draft).toHaveFocus();
      await user.click(
        screen.getByRole('button', { name: `Discard draft for ${label}` })
      );
      const restored = screen.getByRole('button', {
        name: new RegExp(`^Edit ${label}:`),
      });
      expect(restored).toHaveTextContent(originalText ?? '');
      expect(restored).toHaveFocus();
      expect(saveProfileMock).not.toHaveBeenCalled();
      expect(flushSaveMock).not.toHaveBeenCalled();
    }
  );

  it('counts career highlights in the shared Textarea atom', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <SettingsProfileSection artist={artist} onRefresh={vi.fn()} />
    );
    const highlights = screen.getByLabelText('Career highlights');
    expect(highlights.tagName).toBe('TEXTAREA');
    await user.type(highlights, 'Radio play');
    expect(screen.getByText('10/2000')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('warns about a low resolution photo with the warning token', async () => {
    const { container } = render(
      <SettingsProfileSection
        artist={artist}
        avatarQuality={{ status: 'low', width: 200, height: 200 }}
        onRefresh={vi.fn()}
      />
    );
    const notice = screen.getByText(/This photo is only 200x200/);
    expect(notice.parentElement?.className).toContain('border-warning/30');
    expect(notice.parentElement?.className).not.toContain('amber');
    await expectNoA11yViolations(container);
  });
});

it('forwards the stable person identity to avatar fallbacks', () => {
  expect(
    avatarBindings(
      'components/features/dashboard/organisms/settings-profile-section/SettingsProfileSection.tsx'
    )
  ).toEqual(['artist.id']);
});

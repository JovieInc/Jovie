import { render, screen } from '@testing-library/react';
import { isValidElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  session: vi.fn(),
  flag: vi.fn(),
  shell: vi.fn(),
  capture: vi.fn(),
  loadProfiles: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  notFound: mocks.notFound,
  redirect: mocks.redirect,
}));
vi.mock('@/lib/auth/request-session', () => ({
  getRequestSession: mocks.session,
}));
vi.mock('@/lib/auth/cached', () => ({ getCachedAuth: mocks.auth }));
vi.mock('@/lib/flags/server', () => ({ getAppFlagValue: mocks.flag }));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.capture }));
vi.mock('../dashboard/actions/dashboard-data', () => ({
  getDashboardShellData: mocks.shell,
}));
vi.mock('../profiles/data', () => ({
  loadProfilesWorkspaceData: mocks.loadProfiles,
}));
vi.mock('../profiles/ProfilesWorkspace', () => ({
  ProfilesWorkspace: () => null,
}));

import LegacyPresencePage from '../dashboard/presence/page';
import ProfilesPage from '../profiles/page';
import PresencePage, { metadata } from './page';

describe('Profiles public page route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ userId: 'actor-1' });
    mocks.session.mockResolvedValue({
      user: { id: 'ba-actor-1' },
      session: { id: 'session-1', userId: 'ba-actor-1' },
    });
    mocks.flag.mockResolvedValue(true);
    mocks.shell.mockResolvedValue({
      user: { id: 'database-user-1' },
      selectedProfile: {
        id: 'identity-1',
        userId: 'database-user-1',
        username: 'artist',
        displayName: 'Artist',
        bio: 'Current bio',
        createdAt: new Date('2026-11-25T00:00:00.000Z'),
      },
      needsOnboarding: false,
    });
    mocks.loadProfiles.mockResolvedValue({ profileId: 'identity-1' });
  });

  it('names the customer page Identity while preserving the identity description', () => {
    expect(metadata.title).toBe('Identity');
    expect(metadata.description).toBe(
      'Manage who you are and how you are represented across public surfaces'
    );
  });

  it('renders and records Identity-specific shell load failure without loading the inventory', async () => {
    const failure = new Error('dashboard unavailable');
    mocks.shell.mockResolvedValue({ dashboardLoadError: failure });

    render(await PresencePage());

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Failed to load Identity. Please refresh the page.'
    );
    expect(mocks.capture).toHaveBeenCalledWith(
      'Dashboard data load failed on Identity page',
      failure,
      { route: APP_ROUTES.PRESENCE }
    );
    expect(mocks.loadProfiles).not.toHaveBeenCalled();
    expect(mocks.flag).not.toHaveBeenCalled();
  });

  it.each([undefined, false])(
    'loads the supported workspace without a rollout override (%s)',
    async value => {
      mocks.flag.mockResolvedValue(value);

      const result = await PresencePage();

      expect(isValidElement(result)).toBe(true);
      if (!isValidElement(result)) throw new Error('Expected workspace');
      expect(result.props).toMatchObject({
        editableArtist: {
          id: 'identity-1',
          name: 'Artist',
          handle: 'artist',
          tagline: 'Current bio',
        },
        removalPrincipal: {
          appActorId: 'actor-1',
          authUserId: 'ba-actor-1',
          sessionId: 'session-1',
          impersonationSubject: null,
        },
      });
      expect(mocks.loadProfiles).toHaveBeenCalledWith({
        clerkUserId: 'actor-1',
        databaseUserId: 'database-user-1',
        profileId: 'identity-1',
      });
      expect(mocks.flag).not.toHaveBeenCalled();
    }
  );

  it.each([ProfilesPage, LegacyPresencePage])(
    'redirects legacy bookmarks to Identity without a rollout lookup',
    async page => {
      mocks.flag.mockResolvedValue(false);

      await expect(page()).rejects.toThrow('NEXT_REDIRECT');

      expect(mocks.redirect).toHaveBeenCalledWith(APP_ROUTES.PRESENCE);
      expect(mocks.flag).not.toHaveBeenCalled();
    }
  );

  it('keeps unauthenticated callers out of shell and profile loading', async () => {
    mocks.auth.mockResolvedValue({ userId: null });

    await expect(PresencePage()).rejects.toThrow('NEXT_NOT_FOUND');

    expect(mocks.shell).not.toHaveBeenCalled();
    expect(mocks.loadProfiles).not.toHaveBeenCalled();
  });

  it('renders the empty inventory with the unchanged creator scope when no identity is selected', async () => {
    mocks.shell.mockResolvedValue({
      user: { id: 'database-user-1' },
      selectedProfile: null,
      needsOnboarding: false,
    });

    const result = await PresencePage();

    if (!isValidElement(result)) {
      throw new Error('Expected the Profiles workspace element');
    }

    expect(result.props).toEqual({
      data: null,
      scope: {
        actorId: 'actor-1',
        workspaceId: 'no-identity',
        target: 'creator',
      },
    });
    expect(mocks.loadProfiles).not.toHaveBeenCalled();
  });
});

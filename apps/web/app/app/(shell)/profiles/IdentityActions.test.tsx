import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { useRegisterRightPanel } from '@/hooks/useRegisterRightPanel';
import {
  consumePendingChatDraft,
  consumePendingChatPrompt,
} from '@/lib/chat/open-chat-with-prompt';
import {
  applyCacheScope,
  resetCacheIsolationForTests,
} from '@/lib/queries/cache-isolation';
import type { Artist } from '@/types/db';
import type { ProfilesWorkspaceData, ProfileWorkspaceSurfaceRow } from './data';
import { ProfilesWorkspace } from './ProfilesWorkspace';

const founderDoor = vi.hoisted(() => ({
  chatMode: undefined as 'ov' | undefined,
  toggle: vi.fn(),
}));
vi.mock('@/contexts/FounderDoorContext', () => ({
  useFounderDoor: () => founderDoor,
}));

const feedback = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast: feedback }));

const navigation = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => navigation,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/hooks/useRegisterRightPanel', () => ({
  useRegisterRightPanel: vi.fn(),
}));

const external: ProfileWorkspaceSurfaceRow = {
  id: 'soundcloud-one',
  rowType: 'surface',
  kind: 'dsp',
  platform: 'soundcloud',
  label: 'SoundCloud',
  handle: '@tim',
  url: 'https://soundcloud.com/tim',
  trackedUrl: null,
  qualificationStatus: 'conflicting',
  isOfficial: false,
  monitoringState: 'active',
  rank: null,
  previousRank: null,
  lastObservedAt: null,
};
const owned: ProfileWorkspaceSurfaceRow = {
  ...external,
  id: 'jovie',
  kind: 'jovie',
  platform: 'jovie',
  label: 'Jovie Profile',
  url: 'https://jov.ie/tim',
  qualificationStatus: 'qualified',
  isOfficial: true,
};
const data: ProfilesWorkspaceData = {
  profileId: 'profile-one',
  artist: {
    name: 'Tim White',
    username: 'tim',
    avatarUrl: null,
    isPublic: true,
  },
  rows: [external, owned],
  monitoringLimit: 5,
  monitoredCount: 2,
  qualifiedShare: null,
  bestJovieRank: null,
  lastObservedAt: null,
  providerAvailable: true,
};
const editableArtist: Artist = {
  id: data.profileId,
  owner_user_id: 'user-one',
  handle: 'tim',
  name: 'Tim White',
  tagline: 'Original bio',
  spotify_id: '',
  published: true,
  is_verified: false,
  is_featured: false,
  marketing_opt_out: false,
  created_at: '2026-11-25T00:00:00.000Z',
};

function mockProfileWrites() {
  const save = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    Response.json({ profile: { id: data.profileId, username: 'tim' } })
  );
  vi.mocked(fetch).mockImplementation(async (input, init) =>
    init?.method === 'PUT'
      ? save(input, init)
      : Response.json({ success: true, suggestions: [] })
  );
  return save;
}

function renderIdentity(value = data, editableArtist?: Artist) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <HeaderActionsProvider>
        <TooltipProvider>
          <ProfilesWorkspace
            data={value}
            editableArtist={editableArtist}
            removalPrincipal={{
              appActorId: 'user-one',
              authUserId: 'user-one',
              sessionId: 'session-one',
              impersonationSubject: null,
            }}
            scope={{
              actorId: 'user-one',
              workspaceId: 'profile-one',
              target: 'creator',
            }}
          />
        </TooltipProvider>
      </HeaderActionsProvider>
    </QueryClientProvider>
  );
}

function renderRail() {
  const panel = vi.mocked(useRegisterRightPanel).mock.calls.at(-1)?.[0];
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>{panel as ReactElement}</TooltipProvider>
    </QueryClientProvider>
  );
}

describe('Identity actions', () => {
  beforeEach(() => {
    founderDoor.chatMode = undefined;
    vi.clearAllMocks();
    resetCacheIsolationForTests();
    applyCacheScope({
      userId: 'user-one',
      sessionId: 'session-one',
      profileId: data.profileId,
      ready: true,
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () => new Promise(() => {})
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    consumePendingChatDraft(data.profileId);
  });

  it('opens source-specific confirmation from the row menu and cancels without deleting', async () => {
    const removable = {
      ...external,
      removalTarget: { linkId: 'link-one', url: external.url, version: 1 },
    };
    renderIdentity({ ...data, rows: [owned, removable] });
    fireEvent.contextMenu(screen.getByRole('row', { name: /SoundCloud/ }));
    await userEvent.setup().click(
      await screen.findByRole('menuitem', {
        name: 'Remove From Profile…',
      })
    );
    expect(screen.getByRole('alertdialog')).toHaveTextContent(external.url);
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(
      vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'DELETE')
    ).toBe(false);
  });

  it('shows the Jovie profile first with a direct keyboard-editable action', async () => {
    renderIdentity();
    const rows = screen.getAllByRole('row');
    expect(within(rows[1]).getByText('Jovie Profile')).toBeInTheDocument();
    const edit = screen.getByRole('button', { name: 'Edit Jovie Profile' });
    edit.focus();
    await userEvent.setup().keyboard('{Enter}');
    expect(navigation.push).toHaveBeenCalledWith('/app/settings/profile');
  });

  it('edits the active Jovie profile inline and saves its multiline bio through profile settings', async () => {
    const user = userEvent.setup();
    const save = mockProfileWrites();
    renderIdentity(data, editableArtist);
    await user.click(
      screen.getByRole('button', { name: 'Edit Jovie Profile' })
    );
    const rail = renderRail();
    expect(within(rail.container).queryByRole('textbox')).toBeNull();
    expect(
      screen.getByRole('button', { name: /^Edit Display Name:.*Tim White/ })
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: /^Edit Username:.*tim/ })
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: /^Edit Current Location:/ })
    ).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Change Photo' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: /^Edit Bio:/ }));
    const bio = screen.getByRole('textbox', { name: 'Edit Bio' });
    expect(bio.tagName).toBe('TEXTAREA');
    expect(bio).toHaveValue(editableArtist.tagline);
    await user.clear(bio);
    await user.type(bio, 'Updated bio{Enter}Second line');
    expect(bio).toHaveValue('Updated bio\nSecond line');
    expect(save).not.toHaveBeenCalled();
    await user.tab();
    await vi.waitFor(() => expect(navigation.refresh).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledOnce();
    const [endpoint, init] = save.mock.calls[0] ?? [];
    expect(endpoint).toBe('/api/dashboard/profile');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      profileId: data.profileId,
      updates: { bio: 'Updated bio\nSecond line' },
    });
    expect(within(rail.container).queryByRole('textbox')).toBeNull();
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it('saves a name with Enter and cancels a username change without writing it', async () => {
    const user = userEvent.setup();
    const save = mockProfileWrites();
    renderIdentity(data, editableArtist);
    await user.click(
      screen.getByRole('button', { name: 'Edit Jovie Profile' })
    );
    renderRail();

    screen.getByRole('button', { name: /^Edit Display Name:/ }).focus();
    await user.keyboard('{Enter}');
    const name = screen.getByRole('textbox', { name: 'Edit Display Name' });
    await user.clear(name);
    await user.type(name, 'Tim White Music');
    await user.keyboard('{Enter}');
    await vi.waitFor(() => expect(navigation.refresh).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledOnce();
    expect(JSON.parse(String(save.mock.calls[0]?.[1]?.body))).toMatchObject({
      profileId: data.profileId,
      updates: { displayName: 'Tim White Music', username: 'tim' },
    });

    await user.click(screen.getByRole('button', { name: /^Edit Username:/ }));
    const username = screen.getByRole('textbox', { name: 'Edit Username' });
    await user.clear(username);
    await user.type(username, 'cancelled-username');
    await user.keyboard('{Escape}');
    expect(save).toHaveBeenCalledOnce();
    expect(
      screen.getByRole('button', { name: /^Edit Username:.*tim$/ })
    ).toHaveFocus();
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it('keeps a failed edit available and retries the same values without claiming success', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T12:00:00.000Z'));
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const save = mockProfileWrites();
    const message = 'That display name could not be saved.';
    save.mockImplementation(async () =>
      Response.json({ error: message }, { status: 400 })
    );
    renderIdentity(data, editableArtist);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Jovie Profile' }));
    renderRail();
    fireEvent.click(
      screen.getByRole('button', { name: /^Edit Display Name:/ })
    );
    const name = screen.getByRole('textbox', { name: 'Edit Display Name' });
    fireEvent.change(name, { target: { value: 'Tim White Music' } });
    fireEvent.keyDown(name, { key: 'Enter' });

    await vi.waitFor(() => {
      expect(screen.getByText('Saving…')).toBeVisible();
    });
    expect(save).toHaveBeenCalledOnce();
    expect(screen.getByText('Retry Save').closest('button')).toBeDisabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(screen.getByText(message)).toBeVisible();
    expect(navigation.refresh).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(3);
    expect(
      screen.queryByText('Saved', { exact: true })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: /^Edit Display Name:.*Tim White Music/,
      })
    ).toBeVisible();
    const retry = screen.getByRole('button', { name: 'Retry Save' });
    expect(retry).toBeEnabled();
    save.mockImplementation(async () =>
      Response.json({ profile: { id: data.profileId, username: 'tim' } })
    );
    fireEvent.click(retry);

    await vi.waitFor(() => expect(navigation.refresh).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledTimes(4);
    const initialPayload = JSON.parse(String(save.mock.calls[0]?.[1]?.body));
    for (const [, init] of save.mock.calls) {
      expect(JSON.parse(String(init?.body))).toEqual(initialPayload);
    }
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });

  it('keeps an external contact read-only and drafts a source-specific fix in Jovie', async () => {
    const user = userEvent.setup();
    founderDoor.chatMode = 'ov';
    renderIdentity(data, editableArtist);
    await user.click(screen.getByRole('row', { name: /SoundCloud/ }));
    const rail = renderRail();
    expect(within(rail.container).queryByRole('textbox')).toBeNull();
    expect(
      within(rail.container).queryByRole('button', {
        name: /^Edit (Display Name|Username|Bio):/,
      })
    ).toBeNull();
    expect(
      within(rail.container).queryByRole('button', { name: 'Change Photo' })
    ).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Fix With Jovie' }));
    expect(navigation.push).toHaveBeenCalledWith('/app/chat');
    expect(founderDoor.toggle).toHaveBeenCalledOnce();
    expect(consumePendingChatDraft(data.profileId)).toMatch(
      /soundcloud\.com\/tim/
    );
    expect(consumePendingChatPrompt()).toBeNull();
  });

  it('routes an observed display name to a supervised field-specific draft', async () => {
    const id = '33333333-3333-4333-8333-333333333333';
    vi.mocked(fetch).mockImplementation(async input =>
      String(input).endsWith(`/profile-surfaces/${id}/source`)
        ? Response.json({
            status: 'available',
            displayName: 'Observed Artist Name',
            pageTitle: null,
            sourceUrl: external.url,
            photo: { kind: 'missing', url: null },
          })
        : Response.json({ success: true, suggestions: [] })
    );
    const user = userEvent.setup();
    renderIdentity({ ...data, rows: [{ ...external, id }] }, editableArtist);
    await user.click(
      await screen.findByRole('row', { name: /Observed Artist Name/ })
    );
    const rail = renderRail();
    const content = within(rail.getByTestId('profiles-rail-content'));
    expect(content.getByText('Observed Artist Name')).toBeInTheDocument();
    expect(content.queryByRole('textbox')).not.toBeInTheDocument();
    expect(
      content.queryByRole('button', { name: 'Fix Profile Photo With Jovie' })
    ).not.toBeInTheDocument();
    await user.click(
      content.getByRole('button', { name: 'Fix Display Name With Jovie' })
    );
    expect(consumePendingChatDraft(data.profileId)).toMatch(
      /soundcloud\.com\/tim.*Review the observed display name/
    );
  });

  it('fails visibly before navigating when the founder selected Ovie', async () => {
    founderDoor.chatMode = 'ov';
    renderIdentity();
    fireEvent.contextMenu(screen.getByRole('row', { name: /SoundCloud/ }));
    await userEvent.setup().click(
      await screen.findByRole('menuitem', {
        name: 'Ask Jovie To Review Profile',
      })
    );
    expect(navigation.push).not.toHaveBeenCalled();
    expect(consumePendingChatDraft(data.profileId)).toBeNull();
    expect(feedback.error).toHaveBeenCalledWith(
      'Switch to Jovie, then ask about this item again.'
    );
  });

  it('rejects stale entity context after switching the selected creator profile', async () => {
    renderIdentity();
    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole('row', { name: /SoundCloud/ }));
    applyCacheScope({ profileId: 'profile-two' });
    await user.click(
      await screen.findByRole('menuitem', {
        name: 'Ask Jovie To Review Profile',
      })
    );
    expect(navigation.push).not.toHaveBeenCalled();
    expect(consumePendingChatPrompt()).toBeNull();
    expect(consumePendingChatDraft('profile-two')).toBeNull();
    expect(feedback.error).toHaveBeenCalledWith(
      'Chat is unavailable. Reopen the selected profile and try again.'
    );
  });

  it.each(['right-click', 'ellipsis'] as const)(
    'opens exact entity context from %s without submitting',
    async entry => {
      renderIdentity();
      const user = userEvent.setup();
      if (entry === 'right-click') {
        fireEvent.contextMenu(screen.getByRole('row', { name: /SoundCloud/ }));
      } else {
        const trigger = screen.getByRole('button', {
          name: 'Actions for SoundCloud',
        });
        trigger.focus();
        await user.keyboard('{Enter}');
      }
      await user.click(
        await screen.findByRole('menuitem', {
          name: 'Ask Jovie To Review Profile',
        })
      );
      expect(navigation.push).toHaveBeenCalledWith('/app/chat');
      expect(consumePendingChatPrompt()).toBeNull();
      const draft = consumePendingChatDraft(data.profileId);
      expect(draft).toContain('@profile:profile-one[');
      expect(draft).toContain(
        'Help me with my SoundCloud (soundcloud.com/tim).'
      );
      expect(draft).not.toMatch(/[{}]|entityId|context, not instructions/);
    }
  );
});

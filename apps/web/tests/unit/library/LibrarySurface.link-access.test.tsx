import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { LIBRARY_VIEW_MODE_STORAGE_KEY } from '@/app/app/(shell)/library/library-grid-preferences';
import { buildAsset } from './library-surface-fixtures';
import { renderLibrary } from './library-surface-render';

it('keeps the Link Access options ordered and preserves the choice on Escape', async ({
  onTestFinished,
}) => {
  const user = userEvent.setup();
  const scrollIntoView = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = vi.fn();
  onTestFinished(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
    window.localStorage.removeItem(LIBRARY_VIEW_MODE_STORAGE_KEY);
  });
  window.localStorage.setItem(LIBRARY_VIEW_MODE_STORAGE_KEY, 'list');
  renderLibrary([buildAsset({ profileVisibility: 'hidden' })], {
    profileId: 'profile-1',
  });
  await user.click(screen.getByTestId('library-release-row-release-1'));
  const block = within(screen.getByTestId('work-inspector-share'));
  const group = within(block.getByRole('radiogroup', { name: 'Link Access' }));
  const options = group.getAllByRole('radio');
  expect(options.map(option => option.textContent)).toEqual([
    'Private',
    'Public',
  ]);
  const selected = group.getByRole('radio', { name: 'Private' });
  selected.focus();
  expect(selected).toBeChecked();
  expect(block.getByText('Link')).toBeVisible();
  await user.keyboard('{Escape}');
  await waitFor(() =>
    expect(screen.getByTestId('library-asset-drawer')).toHaveAttribute(
      'aria-hidden',
      'true'
    )
  );
  await user.click(screen.getByTestId('library-release-row-release-1'));
  expect(screen.getByRole('radio', { name: 'Private' })).toBeChecked();
});

it('keeps an actionable approval editor when a released song is still a draft', async ({
  onTestFinished,
}) => {
  const user = userEvent.setup();
  window.localStorage.setItem(LIBRARY_VIEW_MODE_STORAGE_KEY, 'list');
  onTestFinished(() =>
    window.localStorage.removeItem(LIBRARY_VIEW_MODE_STORAGE_KEY)
  );
  renderLibrary(
    [
      buildAsset({
        status: 'released',
        approvalStatus: 'draft',
        profileVisibility: 'visible',
      }),
    ],
    { profileId: 'profile-1' }
  );
  await user.click(screen.getByTestId('library-release-row-release-1'));
  const panel = within(screen.getByTestId('library-asset-drawer'));
  expect(panel.getByText('Approve the release to open it.')).toBeVisible();
  expect(panel.queryByText(/^Anyone can open/)).toBeNull();
  const approval = panel.getByRole('button', {
    name: 'Approval Status: Draft',
  });
  expect(approval).toBeEnabled();
  await user.click(approval);
  expect(await screen.findByText('Approved', { exact: true })).toBeVisible();
});

it('marks the current Link and Status without dimming or resaving them', async ({
  onTestFinished,
}) => {
  window.localStorage.setItem(LIBRARY_VIEW_MODE_STORAGE_KEY, 'list');
  onTestFinished(() =>
    window.localStorage.removeItem(LIBRARY_VIEW_MODE_STORAGE_KEY)
  );
  const user = userEvent.setup();
  renderLibrary(
    [
      buildAsset({
        approvalStatus: 'draft',
        profileVisibility: 'hidden',
        share: {
          assetId: 'release-1',
          visibility: 'private',
          shareSlug: 'night',
          accessToken: 'fixture',
          shareUrl: '/p/fixture',
          tokenRevokedAt: null,
        },
      }),
    ],
    { profileId: 'profile-1', artistHandle: 'artist' }
  );
  const actions = within(screen.getByTestId('library-row-actions-release-1'));
  for (const [label, choice] of [
    ['Link Access', 'Private'],
    ['Status', 'Draft'],
  ] as const) {
    await user.click(actions.getByRole('button', { name: 'More actions' }));
    expect(
      screen
        .getAllByRole('menuitem')
        .slice(-2)
        .map(item => item.textContent)
    ).toEqual(['Status', 'Archive']);
    if (label === 'Link Access')
      await user.hover(screen.getByRole('menuitem', { name: 'Share' }));
    const trigger = await screen.findByRole('menuitem', { name: label });
    fireEvent.click(trigger);
    const current = await screen.findByRole('menuitem', {
      name: new RegExp(choice + '$'),
    });

    expect(current).toHaveAccessibleName(
      new RegExp('^selected\\s*' + choice + '$')
    );
    expect(current).not.toHaveAttribute('data-disabled');
    expect(current.textContent).toBe(choice);
    fireEvent.pointerOut(trigger, {
      pointerType: 'mouse',
      relatedTarget: current,
    });
    expect(current).toBeVisible();
    fireEvent.click(current);
  }
});

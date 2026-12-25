import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { LIBRARY_VIEW_MODE_STORAGE_KEY } from '@/app/app/(shell)/library/library-grid-preferences';
import { buildAsset } from './library-surface-fixtures';
import { renderLibrary } from './library-surface-render';

it('keeps the Link Access options ordered and restores focus on Escape', async ({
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
  const trigger = () => screen.getByRole('combobox', { name: 'Link Access' });
  trigger().focus();
  await user.keyboard('{Enter}');
  const options = await screen.findAllByRole('option');
  expect(options.map(option => option.textContent)).toEqual([
    'Private',
    'Public',
  ]);
  await user.keyboard('{Escape}');
  await waitFor(() => expect(trigger()).toHaveFocus());
  expect(trigger()).toHaveTextContent('Private');
});

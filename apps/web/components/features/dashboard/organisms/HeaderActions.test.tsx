import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { HeaderActions } from './HeaderActions';

vi.mock('@/hooks/useBreakpoint', () => ({ useBreakpointDown: () => true }));

it('exposes both actions once through the compact desktop menu', async () => {
  document.documentElement.dataset.desktopRuntime = 'electron';
  try {
    const save = vi.fn();
    render(
      <HeaderActions>
        <button type='button' onClick={save}>
          Save
        </button>
        <button type='button'>Export</button>
      </HeaderActions>
    );
    expect(screen.queryByText('Save')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Page Actions' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Export' })).toBeVisible();
  } finally {
    delete document.documentElement.dataset.desktopRuntime;
  }
});

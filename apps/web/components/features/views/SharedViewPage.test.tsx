import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SAMPLE_VIEW_SPEC } from './ViewRenderer.stories';

const track = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/lib/queries/fetch', () => ({ fetchWithTimeout: fetchMock }));
const TOKEN = 'a'.repeat(32);
vi.mock('@/lib/analytics', () => ({ track }));
vi.mock('./ViewTable', () => ({ ViewTable: () => <div /> }));
vi.mock('@/components/shell/Sparkline', () => ({ Sparkline: () => <div /> }));

import { SharedViewPage } from './SharedViewPage';
import { ViewRenderer } from './ViewRenderer';

const title = 'Weekly snapshot';

function renderSharedView() {
  return render(
    <SharedViewPage
      title={title}
      token={TOKEN}
      updatedAt='2026-11-22T00:00:00.000Z'
    >
      <ViewRenderer spec={SAMPLE_VIEW_SPEC} />
    </SharedViewPage>
  );
}

describe('SharedViewPage', () => {
  beforeEach(() => {
    track.mockClear();
    push.mockClear();
    fetchMock.mockReset();
  });

  it('shows the signup prompt to signed-out visitors and tracks the click', async () => {
    fetchMock.mockResolvedValue({ state: 'anonymous' });
    renderSharedView();
    expect(screen.getByRole('heading', { name: title })).toBeVisible();
    expect(screen.queryByTestId('view-signup-card')).toBeNull();
    expect(track).not.toHaveBeenCalled();
    const signUp = await screen.findByRole('link', { name: 'Sign up' });
    // The view event fires in ViewAnalytics' effect, which React may run after
    // the commit that shows the link, so wait for it instead of reading it now.
    await waitFor(() =>
      expect(track).toHaveBeenCalledWith('shared_view_viewed', {
        signedIn: false,
      })
    );
    expect(signUp.getAttribute('href')).toBe('/signup?ref=view');
    fireEvent.click(signUp);
    expect(track).toHaveBeenCalledWith('shared_view_signup_click');
    expect(screen.queryByText('Save as dashboard')).toBeNull();
  });

  it('saves a view for signed-in users and routes to the copy', async () => {
    fetchMock.mockResolvedValueOnce({ state: 'can-save' }).mockResolvedValue({
      url: 'https://jov.ie/v/n',
      token: 'n'.repeat(32),
      created: true,
    });
    renderSharedView();
    expect(screen.queryByTestId('view-signup-card')).toBeNull();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Save as dashboard' })
    );
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(`/v/${'n'.repeat(32)}`)
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/views/${TOKEN}/save`,
      expect.objectContaining({ method: 'POST' })
    );
    expect(track).toHaveBeenCalledWith('shared_view_saved', { created: true });
  });

  it('shows an inline error and re-enables the button on failure', async () => {
    fetchMock
      .mockResolvedValueOnce({ state: 'can-save' })
      .mockRejectedValue(new Error('boom'));
    renderSharedView();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Save as dashboard' })
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not save this view'
    );
    expect(
      screen.getByRole('button', { name: 'Save as dashboard' })
    ).toBeEnabled();
    expect(push).not.toHaveBeenCalled();
  });

  it.each(['owner', 'saved'])(
    'shows the dashboard link for a viewer with state %s',
    async state => {
      fetchMock.mockResolvedValue({ state });
      renderSharedView();
      expect(
        await screen.findByRole('link', { name: 'In your dashboards' })
      ).toHaveAttribute('href', '/app/dashboards');
      expect(
        screen.queryByRole('button', { name: 'Save as dashboard' })
      ).toBeNull();
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/views/${TOKEN}`,
        expect.objectContaining({ cache: 'no-store' })
      );
    }
  );

  it('keeps the view readable when viewer state is unavailable', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    renderSharedView();
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeVisible();
    expect(screen.getByTestId('view-renderer')).toBeVisible();
    expect(track).not.toHaveBeenCalled();
  });
});
describe('SharedViewPage certificate', () => {
  it('has no axe violations for a shared view', async () => {
    fetchMock.mockResolvedValue({ state: 'can-save' });
    const { container } = renderSharedView();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
    );
    await expectNoA11yViolations(container, { iframes: false });
  });
});

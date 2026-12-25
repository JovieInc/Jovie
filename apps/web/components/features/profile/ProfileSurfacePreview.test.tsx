import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import { ProfileSurfacePreview } from './ProfileSurfacePreview';
import meta from './ProfileSurfacePreview.stories';

describe('ProfileSurfacePreview', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the live profile without a page heading, a visitor lookup or an address change', () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('no network')));
    vi.stubGlobal('fetch', fetchSpy);
    const address = globalThis.location.href;

    renderWithQueryClient(<ProfileSurfacePreview {...meta.args} />);

    expect(screen.getByText('Night Ferry')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.queryByRole('main')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(globalThis.location.href).toBe(address);
  });

  it('leaves the header social icons out only when asked', () => {
    const { container, rerender } = renderWithQueryClient(
      <ProfileSurfacePreview {...meta.args} />
    );
    const instagram = () => container.querySelector('a[href*="instagram.com"]');
    expect(instagram()).not.toBeNull();

    rerender(<ProfileSurfacePreview {...meta.args} hideHeaderSocialLinks />);
    expect(instagram()).toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderWithQueryClient(
      <ProfileSurfacePreview {...meta.args} />
    );
    await expectNoA11yViolations(container);
  });
});

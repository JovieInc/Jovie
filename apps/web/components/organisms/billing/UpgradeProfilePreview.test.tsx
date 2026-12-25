import { render as renderBare, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { renderWithQueryClient as render } from '@/tests/utils/test-utils';
import { UpgradeProfilePreview } from './UpgradeProfilePreview';
import {
  STORY_PREVIEW,
  STORY_PREVIEW_LONG_NAME,
} from './upgrade-story-fixtures';

describe('UpgradeProfilePreview', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends no visit or engagement analytics, because it is not a fan visit', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL) => new Response('{}')
    );
    const beacon = vi.fn((_url: string) => true);
    vi.stubGlobal('fetch', fetchMock);
    Object.defineProperty(globalThis.navigator, 'sendBeacon', {
      configurable: true,
      value: beacon,
    });
    render(<UpgradeProfilePreview preview={STORY_PREVIEW} />);
    await screen.findByTestId('upgrade-profile-preview');
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(0));
    const urls = [...fetchMock.mock.calls, ...beacon.mock.calls].map(call =>
      String(call[0])
    );
    expect(
      urls.filter(url => /audience\/visit|pac-event|\/api\/track/.test(url))
    ).toEqual([]);
  });

  it("labels the artist's own page by name and address, and is not interactive", async () => {
    const { container } = render(
      <UpgradeProfilePreview preview={STORY_PREVIEW} />
    );
    const figure = screen.getByTestId('upgrade-profile-preview');
    expect(figure.tagName).toBe('FIGURE');
    expect(
      screen.getByText(
        `Ivo Lindqvist's page at jov.ie/${STORY_PREVIEW.artist.username}`
      )
    ).toBeInTheDocument();
    const page = container.querySelector('[inert]');
    expect(page).not.toBeNull();
    expect(page).toHaveAttribute('aria-hidden', 'true');
    expect(page?.textContent).toContain('Ivo Lindqvist');
    expect(screen.queryByTestId('profile-preview-label')).toBeNull();
    expect(screen.queryByTestId('profile-preview-exit')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it("draws without the host page's providers, so any page can lazy-load it", async () => {
    renderBare(<UpgradeProfilePreview preview={STORY_PREVIEW} />);
    expect(
      await screen.findByTestId('upgrade-profile-preview')
    ).toHaveTextContent('Ivo Lindqvist');
  });

  it('keeps a very long name inside the frame', () => {
    render(<UpgradeProfilePreview preview={STORY_PREVIEW_LONG_NAME} />);
    const figure = screen.getByTestId('upgrade-profile-preview');
    expect(figure).toHaveClass('overflow-hidden');
    expect(figure).toHaveTextContent(
      'Ivo Lindqvist and the Midnight Harbour Lights Orchestra'
    );
  });
});

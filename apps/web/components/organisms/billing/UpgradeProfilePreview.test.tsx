import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { renderWithQueryClient as render } from '@/tests/utils/test-utils';
import { UpgradeProfilePreview } from './UpgradeProfilePreview';
import {
  STORY_PREVIEW,
  STORY_PREVIEW_LONG_NAME,
} from './upgrade-story-fixtures';

describe('UpgradeProfilePreview', () => {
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

  it('keeps a very long name inside the frame', () => {
    render(<UpgradeProfilePreview preview={STORY_PREVIEW_LONG_NAME} />);
    const figure = screen.getByTestId('upgrade-profile-preview');
    expect(figure).toHaveClass('overflow-hidden');
    expect(figure).toHaveTextContent(
      'Ivo Lindqvist and the Midnight Harbour Lights Orchestra'
    );
  });
});

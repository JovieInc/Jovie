import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PRO_PLAN_DISPLAY_NAME as PRO_NAME } from '@/lib/config/plan-prices';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { UpgradeHeading, UpgradeScreen } from './UpgradeScreen';

describe('UpgradeScreen', () => {
  it('draws the mark, one centred column and the preview below it, with no app frame', async () => {
    const { container } = render(
      <UpgradeScreen
        back={<button type='button'>Not Now</button>}
        preview={<figure data-testid='preview'>Page</figure>}
      >
        <UpgradeHeading>{PRO_NAME}</UpgradeHeading>
      </UpgradeScreen>
    );

    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toHaveClass('min-h-svh');
    const heading = screen.getByRole('heading', { name: PRO_NAME });
    expect(heading).toHaveClass('font-display');
    expect(main.querySelector('header')).toHaveClass('justify-between');
    const preview = screen.getByTestId('preview');
    expect(
      heading.compareDocumentPosition(preview) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not Now' })).toBeInTheDocument();
    expect(
      container.querySelector('[data-testid="app-shell-frame"]')
    ).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('keeps the action usable after a preview error', () => {
    function FailedPreview(): never {
      throw new Error('Preview unavailable');
    }
    render(
      <UpgradeScreen preview={<FailedPreview />}>
        <button type='button'>Continue</button>
      </UpgradeScreen>
    );
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
    expect(screen.queryByRole('figure')).not.toBeInTheDocument();
  });

  it('leaves out the back slot and preview when there are none', () => {
    render(
      <UpgradeScreen>
        <h1>Title</h1>
      </UpgradeScreen>
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('figure')).not.toBeInTheDocument();
  });
});

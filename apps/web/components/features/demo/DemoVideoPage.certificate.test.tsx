import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { DemoVideoPage } from './DemoVideoPage';

describe('DemoVideoPage certificate', () => {
  it('renders the headline, player and both calls to action axe-clean', async () => {
    const user = userEvent.setup();
    const { container } = render(<DemoVideoPage />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Jovie Turns Artist Signals Into Execution',
      })
    ).toBeInTheDocument();
    const download = screen.getByRole('link', { name: 'Download demo' });
    expect(download).toHaveAttribute('download', 'jovie-demo.mp4');
    const tryIt = screen.getByRole('link', { name: 'Try it free' });
    expect(tryIt).toHaveAttribute('href', '/start');

    download.focus();
    await user.tab();
    expect(tryIt).toHaveFocus();
    await expectNoA11yViolations(container);
  });

  it('stays axe-clean inside a right-to-left document', async () => {
    const { container } = render(
      <div dir='rtl'>
        <DemoVideoPage />
      </div>
    );

    expect(screen.getByTestId('demo-video-page')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});

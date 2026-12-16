import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  DEMO_MOMENTS,
  type DemoMoment,
} from '@/lib/release-planning/demo-plan';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReleaseMomentDrawer } from './ReleaseMomentDrawer';

const sampleMoment = DEMO_MOMENTS[0] as DemoMoment;

describe('ReleaseMomentDrawer', () => {
  it('shows the moment workflow and the fan notification preview', () => {
    render(<ReleaseMomentDrawer moment={sampleMoment} onClose={vi.fn()} />);

    expect(screen.getByTestId('release-moment-drawer')).toBeInTheDocument();
    expect(screen.getByText(sampleMoment.title)).toBeInTheDocument();
    expect(screen.getByTestId('fan-notification-preview')).toBeInTheDocument();
  });

  it('closes the drawer from its close control', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ReleaseMomentDrawer moment={sampleMoment} onClose={onClose} />);

    await user.click(screen.getByTestId('release-moment-drawer-close'));

    expect(onClose).toHaveBeenCalled();
  });

  it('renders nothing with no selected moment', () => {
    render(<ReleaseMomentDrawer moment={null} onClose={vi.fn()} />);

    expect(screen.queryByTestId('release-moment-drawer')).toBeNull();
  });

  it('has no axe violations with a selected moment', async () => {
    render(<ReleaseMomentDrawer moment={sampleMoment} onClose={vi.fn()} />);
    await expectNoA11yViolations(document.body);
  });
});

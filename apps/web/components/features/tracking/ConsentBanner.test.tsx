import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ConsentBanner } from './ConsentBanner';

const getConsentState = vi.hoisted(() => vi.fn());
const setConsentState = vi.hoisted(() => vi.fn());
const isGPCEnabled = vi.hoisted(() => vi.fn());

vi.mock('@/lib/tracking/consent', () => ({
  getConsentState,
  setConsentState,
  isGPCEnabled,
}));

describe('ConsentBanner', () => {
  beforeEach(() => {
    getConsentState.mockReturnValue('undecided');
    isGPCEnabled.mockReturnValue(false);
    setConsentState.mockReset();
  });

  it('persists an accept decision from the banner', async () => {
    const user = userEvent.setup();
    render(<ConsentBanner />);

    await user.click(await screen.findByRole('button', { name: 'Accept' }));

    expect(setConsentState).toHaveBeenCalledWith('accepted');
    expect(screen.queryByLabelText('Cookie Consent')).toBeNull();
  });

  it('persists a decline decision from the banner', async () => {
    const user = userEvent.setup();
    render(<ConsentBanner />);

    await user.click(await screen.findByRole('button', { name: 'Decline' }));

    expect(setConsentState).toHaveBeenCalledWith('rejected');
  });

  it('renders nothing when consent is already decided', () => {
    getConsentState.mockReturnValue('accepted');
    const { container } = render(<ConsentBanner />);
    expect(container).toBeEmptyDOMElement();
  });

  it('has no axe violations while undecided', async () => {
    const { container } = render(<ConsentBanner />);
    await screen.findByRole('button', { name: 'Accept' });
    await expectNoA11yViolations(container);
  });
});

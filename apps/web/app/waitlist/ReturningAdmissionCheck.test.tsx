import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReturningAdmissionCheck } from './ReturningAdmissionCheck';

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));
vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ isLoaded: true, isSignedIn: true, userId: 'user-1' }),
}));

function claimAnswers(body: unknown) {
  const fetchMock = vi.fn(async (_url: string) => Response.json(body));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('ReturningAdmissionCheck', () => {
  beforeEach(() => {
    replace.mockReset();
    vi.unstubAllGlobals();
  });

  it('sends an artist who is now admitted to checkout', async () => {
    const fetchMock = claimAnswers({ claimed: 1, readyForCheckout: true });

    render(<ReturningAdmissionCheck />);

    await waitFor(() =>
      expect(replace).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('/onboarding/checkout')
      )
    );
    const claims = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes('/api/onboarding/claim')
    );
    expect(claims).toHaveLength(1);
  });

  it('draws nothing and leaves the receipt open when still held', async () => {
    const fetchMock = claimAnswers({ claimed: 0 });

    const { container } = render(<ReturningAdmissionCheck />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    expect(replace).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });
});

import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReferralStartApply } from './ReferralStartApply';

const searchParams = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useSearchParams: () => searchParams,
}));

describe('ReferralStartApply (certificate)', () => {
  it('renders no DOM for empty and error paths', async () => {
    searchParams.delete('ref');
    const empty = render(<ReferralStartApply isSignedIn={false} />);
    expect(empty.container).toBeEmptyDOMElement();
    await expectNoA11yViolations(empty.container);

    searchParams.set('ref', 'artist-code');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')));
    const error = render(<ReferralStartApply isSignedIn />);
    expect(error.container).toBeEmptyDOMElement();
    await expectNoA11yViolations(error.container);
    vi.unstubAllGlobals();
  });
});

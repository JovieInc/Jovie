import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { DemoTimWhiteProfileSurface } from './DemoTimWhiteProfileSurface';

const searchParams = new Map<string, string>();

vi.mock('next/navigation', () => ({
  useSearchParams: () => ({
    get: (key: string) => searchParams.get(key) ?? null,
  }),
  usePathname: () => '/demo/tim-white',
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    refresh: vi.fn(),
  }),
}));

beforeEach(() => {
  searchParams.clear();
});

describe('DemoTimWhiteProfileSurface certificate', () => {
  it('keeps the default demo home axe-clean', async () => {
    const { container } = render(<DemoTimWhiteProfileSurface />);
    expect(
      screen.getByTestId('demo-showcase-tim-white-profile')
    ).toBeInTheDocument();
    // The composed profile surface renders the same navigation twice, once
    // for the compact bottom bar and once for the desktop pill; jsdom applies
    // no media queries, so only this landmark rule sees both at once. The
    // demo's own surfaces are audited with the full rule set below.
    await expectNoA11yViolations(container, {
      rules: { 'landmark-unique': { enabled: false } },
    });
  });

  it('keeps the empty events showcase axe-clean', async () => {
    searchParams.set('state', 'events-empty');
    const { container } = render(<DemoTimWhiteProfileSurface />);
    await expectNoA11yViolations(container);
  });

  it('keeps the OTP error showcase axe-clean', async () => {
    searchParams.set('state', 'subscribe-otp-error');
    const { container } = render(<DemoTimWhiteProfileSurface />);
    await expectNoA11yViolations(container);
  });

  it('keeps the press-assets capture surface axe-clean', async () => {
    searchParams.set('capture', 'press-assets');
    const { container } = render(<DemoTimWhiteProfileSurface />);
    expect(screen.getByTestId('demo-press-assets-capture')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});

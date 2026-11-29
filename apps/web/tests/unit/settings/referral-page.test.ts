import { isValidElement, type ReactNode, Suspense } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';

const APP_USER_ID = '18d83231-ea6d-4423-907c-e7e3cd8d3f53';

const mocks = vi.hoisted(() => ({
  getCachedAuth: vi.fn(),
  getOrCreateReferralCode: vi.fn(),
}));

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: mocks.getCachedAuth,
}));

vi.mock('@/lib/env-public', () => ({
  publicEnv: { NEXT_PUBLIC_APP_URL: 'https://jov.ie' },
}));

vi.mock('@/lib/referrals/service', () => ({
  getOrCreateReferralCode: mocks.getOrCreateReferralCode,
}));

// The page renders no gated row; keep the upgrade-checkout graph out of
// this node import.
vi.mock('@/components/molecules/settings/SettingsPlanGateLabel', () => ({
  SettingsPlanGateLabel: () => null,
}));

/** Strings a server tree would show, rendering async server components. */
async function renderedText(node: ReactNode): Promise<string[]> {
  if (node === null || node === undefined || typeof node === 'boolean') {
    return [];
  }
  if (typeof node === 'string' || typeof node === 'number') {
    return [String(node)];
  }
  if (Array.isArray(node)) {
    return (await Promise.all(node.map(renderedText))).flat();
  }
  if (!isValidElement(node)) return [];
  const props = node.props as Record<string, unknown>;
  const own = ['title', 'description'].flatMap(key =>
    typeof props[key] === 'string' ? [props[key] as string] : []
  );
  if (
    typeof node.type === 'function' &&
    node.type.constructor.name === 'AsyncFunction'
  ) {
    const rendered = await (node.type as (p: unknown) => Promise<ReactNode>)(
      props
    );
    return [...own, ...(await renderedText(rendered))];
  }
  if (typeof node.type === 'function') {
    // Plain server components render here; a component whose hooks throw
    // outside React is read through its props and children.
    try {
      const rendered = (node.type as (p: unknown) => ReactNode)(props);
      return [...own, ...(await renderedText(rendered))];
    } catch {
      return [...own, ...(await renderedText(props.children as ReactNode))];
    }
  }
  return [...own, ...(await renderedText(props.children as ReactNode))];
}

function findSuspense(node: ReactNode): { fallback: ReactNode } | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findSuspense(child);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  const props = node.props as { children?: ReactNode; fallback?: ReactNode };
  if (node.type === Suspense) return { fallback: props.fallback };
  if (typeof node.type === 'function') {
    try {
      return findSuspense((node.type as (p: unknown) => ReactNode)(props));
    } catch {
      return findSuspense(props.children);
    }
  }
  return findSuspense(props.children);
}

describe('settings referral page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCachedAuth.mockResolvedValue({ userId: APP_USER_ID });
    mocks.getOrCreateReferralCode.mockResolvedValue({
      code: 'artist-code',
      isNew: false,
    });
  });

  it('serves the canonical page and redirects the legacy alias to it', async () => {
    const nextConfigModule = await import('../../../next.config.js');
    const nextConfig = nextConfigModule.default ?? nextConfigModule;
    const redirects = await nextConfig.redirects();
    const settingsReferralRedirect = redirects.find(
      (redirect: { source: string }) =>
        redirect.source === '/app/settings/referral'
    );

    expect(settingsReferralRedirect).toBeUndefined();

    const referralsRedirect = redirects.find(
      (redirect: { source: string }) => redirect.source === '/app/referrals'
    );

    expect(referralsRedirect).toMatchObject({
      source: '/app/referrals',
      destination: APP_ROUTES.SETTINGS_REFERRAL,
      permanent: false,
    });
  });

  it('creates the referral code for the authenticated app user ID', async () => {
    const { default: SettingsReferralPage } = await import(
      '../../../app/app/(shell)/settings/referral/page'
    );

    await renderedText(await SettingsReferralPage());

    expect(mocks.getOrCreateReferralCode).toHaveBeenCalledWith(APP_USER_ID);
  });

  it('promises no commission or payout the program cannot show (signed-in audit TRU-02)', async () => {
    // Nothing reads /signup?ref= and nothing records or pays a commission,
    // so the page may only say what the link does.
    const { default: SettingsReferralPage } = await import(
      '../../../app/app/(shell)/settings/referral/page'
    );

    const text = (await renderedText(await SettingsReferralPage())).join(' ');

    expect(text).toContain('Referral link');
    expect(text).not.toMatch(/earn|commission|payment|payout|%|subscribes/i);
  });

  it('renders the section before the referral code resolves, with the link row reserved (VS-01)', async () => {
    mocks.getOrCreateReferralCode.mockReturnValue(new Promise(() => {}));
    const { default: SettingsReferralPage } = await import(
      '../../../app/app/(shell)/settings/referral/page'
    );

    // The page itself must not wait on the code: it returns its tree
    // synchronously and leaves the code to the Suspense boundary.
    const page: unknown = SettingsReferralPage();

    expect(page).not.toBeInstanceOf(Promise);
    const boundary = findSuspense(page as ReactNode);
    expect(boundary).not.toBeNull();
    expect(await renderedText(boundary?.fallback)).toContain('Referral link');
  });
});

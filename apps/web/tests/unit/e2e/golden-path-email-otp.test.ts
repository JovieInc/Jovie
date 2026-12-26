// @vitest-environment node
import type { Page, Route } from '@playwright/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prepareBetterAuthEmailOtp } from '@/tests/helpers/auth';

const sensitive = vi.hoisted(() => vi.fn());
vi.mock('@/tests/helpers/vercel-preview', async importOriginal => ({
  ...(await importOriginal<typeof import('@/tests/helpers/vercel-preview')>()),
  recordPlaywrightSensitiveValues: sensitive,
}));
vi.mock('@playwright/test', async importOriginal => ({
  ...(await importOriginal<typeof import('@playwright/test')>()),
  expect: Object.assign(
    (target: { isEnabled(): Promise<boolean> }) => ({
      toBeEnabled: async () => expect(await target.isEnabled()).toBe(true),
      toBeVisible: async () => undefined,
      toBeTruthy: () => undefined,
    }),
    {
      poll: (read: () => Promise<boolean>) => ({
        toBe: async (value: boolean) => expect(await read()).toBe(value),
      }),
    }
  ),
}));

const NOW = 1_800_000_000_000;
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

function renderedAuth() {
  let field = '';
  let handler: ((route: Route) => Promise<void>) | undefined;
  const order: string[] = [];
  const response = {
    status: () => 200,
    text: async () => '{"user":{"id":"real-ba-user"}}',
  };
  const fulfill = vi.fn(async () => {
    order.push('response-fulfilled');
  });
  const route = {
    fetch: async () => response,
    fulfill,
    abort: vi.fn(),
  } as unknown as Route;
  const typeCode = vi.fn(async (_code: string) => {
    if (!handler) throw new Error('Missing auth barrier');
    await handler(route);
  });
  const click = async () => {
    vi.setSystemTime(Date.now() + 1_000);
  };
  const input = {
    fill: async (value: string) => {
      field = value;
    },
    inputValue: async () => field,
  };
  const button = { isEnabled: async () => true, click };
  const unroute = vi.fn();
  const page = {
    goto: vi.fn(),
    getByLabel: (label: string) => {
      expect(label).toBe('Digit 1 of 6');
      return { pressSequentially: typeCode };
    },
    getByRole: (role: string, options: { name: string; exact?: boolean }) => {
      if (role === 'textbox') {
        expect(options).toEqual({ name: 'Email', exact: true });
        return input;
      }
      expect(role).toBe('button');
      return options.name === 'Change email'
        ? { click: async () => undefined }
        : button;
    },
    // Full /signin and /signup open email as its own step (JOV-17935).
    locator: vi.fn(() => ({
      first: () => ({
        waitFor: async () => undefined,
        isVisible: async () => true,
        click: async () => order.push('email-step-opened'),
      }),
    })),
    waitForResponse: async () => ({ ok: () => true }),
    route: async (_pattern: string, next: (route: Route) => Promise<void>) => {
      handler = next;
    },
    unroute,
  } as unknown as Page;
  return { page, typeCode, fulfill, unroute, order };
}

describe('rendered Better Auth OTP preparation', () => {
  it('types the resolved real code after the latest resend and retains the real response barrier', async () => {
    const browser = renderedAuth();
    const resolveOtp = vi.fn().mockResolvedValue('654321');
    const beforeResponseFulfill = vi.fn(async () => {
      browser.order.push('app-user-prepared');
    });
    const prepared = await prepareBetterAuthEmailOtp(browser.page, {
      email: 'browse-ready+synthetic-prodcert-fresh123@jov.ie',
      entryPath: '/signin?redirect_url=%2Fstart',
      recovery: {
        initialEmail: 'browse-ready+synthetic-prodcert-initial123@jov.ie',
        resendCode: true,
      },
      resolveOtp,
      beforeResponseFulfill,
    });
    await expect(prepared.submit()).resolves.toEqual({
      betterAuthUserId: 'real-ba-user',
    });
    expect(resolveOtp).toHaveBeenCalledWith({
      email: 'browse-ready+synthetic-prodcert-fresh123@jov.ie',
      startedAtMs: NOW + 2_000,
      timeoutMs: 30_000,
    });
    expect(browser.typeCode).toHaveBeenCalledWith('654321');
    expect(sensitive).toHaveBeenCalledWith(['654321']);
    expect(beforeResponseFulfill).toHaveBeenCalledWith('real-ba-user');
    expect(browser.order).toEqual([
      'email-step-opened',
      'app-user-prepared',
      'response-fulfilled',
    ]);
    expect(browser.fulfill).toHaveBeenCalledWith({
      response: expect.anything(),
      body: '{"user":{"id":"real-ba-user"}}',
    });
    await prepared.dispose();
    expect(browser.unroute).toHaveBeenCalledWith(
      '**/api/auth/sign-in/email-otp',
      expect.any(Function)
    );
  });

  it('retains the local deterministic code when no resolver is supplied', async () => {
    const browser = renderedAuth();
    const prepared = await prepareBetterAuthEmailOtp(browser.page, {
      email: 'gp-local123+e2e@test.jovie.com',
      entryPath: '/signin',
    });
    await prepared.submit();
    expect(browser.typeCode).toHaveBeenCalledWith('424242');
  });

  it('never falls back to a deterministic code when real OTP resolution fails', async () => {
    const browser = renderedAuth();
    const prepared = await prepareBetterAuthEmailOtp(browser.page, {
      email: 'browse-ready+synthetic-prodcert-fresh123@jov.ie',
      entryPath: '/signin',
      resolveOtp: async () => {
        throw new Error('fresh staging OTP unavailable');
      },
    });
    await expect(prepared.submit()).rejects.toThrow(
      'fresh staging OTP unavailable'
    );
    expect(browser.typeCode).not.toHaveBeenCalled();
  });

  it('refuses malformed resolved codes without exposing their value', async () => {
    const browser = renderedAuth();
    const prepared = await prepareBetterAuthEmailOtp(browser.page, {
      email: 'browse-ready+synthetic-prodcert-fresh123@jov.ie',
      entryPath: '/signin',
      resolveOtp: async () => 'not-a-code',
    });
    await expect(prepared.submit()).rejects.toThrow(
      'resolver returned an invalid code'
    );
    expect(browser.typeCode).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  flag: vi.fn(() => true),
  find: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('next/link', () => ({
  default: (props: { href: string; children: unknown }) => props,
}));
vi.mock('@/lib/flags/code-flags', () => ({
  isCodeFlagEnabled: mocks.flag,
}));
vi.mock('@/lib/smart-link-mvp/store', () => ({
  findSmartLinkByCode: mocks.find,
}));

describe('/l/[code]/claim', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.flag.mockReturnValue(true);
    mocks.find.mockResolvedValue({
      code: 'abcd2345',
      title: 'Creep',
      providers: [],
    });
  });

  it('404s when gated off, invalid, or missing', async () => {
    const page = await import('./page');
    mocks.flag.mockReturnValue(false);
    await expect(
      page.default({ params: Promise.resolve({ code: 'abcd2345' }) })
    ).rejects.toThrow('NOT_FOUND');

    mocks.flag.mockReturnValue(true);
    await expect(
      page.default({ params: Promise.resolve({ code: 'nope' }) })
    ).rejects.toThrow('NOT_FOUND');

    mocks.find.mockResolvedValueOnce(null);
    await expect(
      page.default({ params: Promise.resolve({ code: 'abcd2345' }) })
    ).rejects.toThrow('NOT_FOUND');
  });

  it('renders the unclaimed claim copy for a known link', async () => {
    const page = await import('./page');
    const rendered = await page.default({
      params: Promise.resolve({ code: 'abcd2345' }),
    });
    expect(rendered).toBeTruthy();
    expect(page.metadata).toMatchObject({
      title: 'Claim this Jovie link',
      robots: { index: false, follow: false },
    });
  });
});

import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { useAuthRouteConfig } from '@/hooks/useAuthRouteConfig';

const { mockUsePathname, mockUseSearchParams } = vi.hoisted(() => ({
  mockUsePathname: vi.fn(),
  mockUseSearchParams: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
  useSearchParams: () => mockUseSearchParams(),
}));

describe('useAuthRouteConfig', () => {
  beforeEach(() => {
    mockUseSearchParams.mockReturnValue(new URLSearchParams());
  });

  it('keeps chat detail breadcrumbs pinned to the shared chat label', () => {
    mockUsePathname.mockReturnValue('/app/chat/conv-123');

    const { result } = renderHook(() => useAuthRouteConfig());

    expect(result.current.breadcrumbs).toEqual([
      {
        label: 'New Chat',
        href: '/app/chat/conv-123',
      },
    ]);
    expect(result.current.isChatRoute).toBe(true);
  });

  it('uses Inbox as the single shell title for the root opportunity surface', () => {
    mockUsePathname.mockReturnValue(APP_ROUTES.DASHBOARD);

    const { result } = renderHook(() => useAuthRouteConfig());

    expect(result.current.breadcrumbs).toEqual([
      { label: 'Home', href: APP_ROUTES.DASHBOARD },
    ]);
  });

  it('preserves non-chat dynamic-style segments as their own label', () => {
    mockUsePathname.mockReturnValue('/app/library/thread-123');

    const { result } = renderHook(() => useAuthRouteConfig());

    expect(result.current.breadcrumbs).toEqual([
      {
        label: 'Thread 123',
        href: '/app/library/thread-123',
      },
    ]);
    expect(result.current.section).toBe('library');
  });

  it('labels the releases library view as Releases', () => {
    mockUsePathname.mockReturnValue('/app/library');
    mockUseSearchParams.mockReturnValue(new URLSearchParams('view=releases'));

    const { result } = renderHook(() => useAuthRouteConfig());

    expect(result.current.breadcrumbs).toEqual([
      { label: 'Releases', href: '/app/library' },
    ]);
  });

  it('labels the default library route as Work', () => {
    mockUsePathname.mockReturnValue('/app/library');

    const { result } = renderHook(() => useAuthRouteConfig());

    expect(result.current.breadcrumbs).toEqual([
      { label: 'Work', href: '/app/library' },
    ]);
    expect(result.current.isTableRoute).toBe(true);
  });

  it('keeps other library views labeled Work', () => {
    mockUsePathname.mockReturnValue('/app/library');
    mockUseSearchParams.mockReturnValue(new URLSearchParams('view=audio'));

    const { result } = renderHook(() => useAuthRouteConfig());

    expect(result.current.breadcrumbs).toEqual([
      { label: 'Work', href: '/app/library' },
    ]);
  });

  it.each([
    ['', 'Contacts'],
    ['tab=contacts', 'Contacts'],
    ['tab=audience', 'Audience'],
    ['tab=insights', 'Insights'],
  ])(
    'titles the contacts workspace %s with the tab name %s',
    (query, label) => {
      mockUsePathname.mockReturnValue(APP_ROUTES.CONTACTS);
      mockUseSearchParams.mockReturnValue(new URLSearchParams(query));

      const { result } = renderHook(() => useAuthRouteConfig());

      expect(result.current.breadcrumbs).toEqual([
        { label, href: APP_ROUTES.CONTACTS },
      ]);
    }
  );

  it('titles the legacy insights route Insights', () => {
    mockUsePathname.mockReturnValue(APP_ROUTES.INSIGHTS);

    const { result } = renderHook(() => useAuthRouteConfig());

    expect(result.current.breadcrumbs).toEqual([
      { label: 'Insights', href: APP_ROUTES.INSIGHTS },
    ]);
  });

  it('treats the canonical tour dates route as a dashboard table surface', () => {
    mockUsePathname.mockReturnValue('/app/tour-dates');

    const { result } = renderHook(() => useAuthRouteConfig());

    expect(result.current.section).toBe('dashboard');
    expect(result.current.isTableRoute).toBe(true);
    expect(result.current.breadcrumbs).toEqual([
      { label: 'Tour dates', href: '/app/tour-dates' },
    ]);
  });

  it('uses the server-provided OV mode even when a rewrite exposes the legacy pathname', () => {
    mockUsePathname.mockReturnValue('/app/admin/ops');

    const { result } = renderHook(() => useAuthRouteConfig('ov'));

    expect(result.current.section).toBe('ov');
    expect(result.current.showMobileTabs).toBe(false);
  });

  it('labels canonical Ops as an OV shell screen', () => {
    mockUsePathname.mockReturnValue(APP_ROUTES.HUD);

    const { result } = renderHook(() => useAuthRouteConfig('ov'));

    expect(result.current.section).toBe('ov');
    expect(result.current.showMobileTabs).toBe(false);
    expect(result.current.breadcrumbs).toEqual([
      { label: 'Ops', href: APP_ROUTES.HUD },
    ]);
  });

  it('keeps customer routes in customer sections', () => {
    mockUsePathname.mockReturnValue(APP_ROUTES.CHAT);

    const { result } = renderHook(() => useAuthRouteConfig('customer'));

    expect(result.current.section).toBe('dashboard');
    expect(result.current.showMobileTabs).toBe(true);
  });
});

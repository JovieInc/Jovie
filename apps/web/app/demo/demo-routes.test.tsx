import { render, screen } from '@testing-library/react';
import { notFound } from 'next/navigation';
import { isValidElement, Suspense } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DemoAudiencePage from './audience/page';
import FounderDemoVideoPage from './founder-video/page';
import DemoLayout from './layout';
import DemoShowcasePage from './showcase/[surface]/page';

vi.mock('@/features/demo/DemoAudienceWorkspace', () => ({
  DemoAudienceWorkspace: () => <p>Audience workspace</p>,
}));
vi.mock('@/features/demo/FounderDemoRecordingSurface', () => ({
  FounderDemoRecordingSurface: () => <p>Founder recording</p>,
}));
vi.mock('@/features/demo/DemoPublicProfileSurface', () => ({
  DemoPublicProfileSurface: () => <p>Public profile</p>,
}));
vi.mock('@/features/demo/DemoShowcaseSurface', () => ({
  DemoShowcaseSurface: ({ surface }: { surface: string }) => (
    <p>Showcase {surface}</p>
  ),
}));

const showcase = (surface: string) =>
  DemoShowcasePage({ params: Promise.resolve({ surface }) });

describe('demo routes', () => {
  beforeEach(() => {
    vi.mocked(notFound).mockReset();
    vi.mocked(notFound).mockImplementation(() => {
      throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
    });
  });

  it('rejects a surface that does not exist before it renders anything', async () => {
    await expect(showcase('no-such-surface')).rejects.toThrow('404');
  });

  it('keeps Suspense out of the layout, where it would send 200 before a 404', () => {
    const child = <p>Child</p>;
    expect(DemoLayout({ children: child })).toBe(child);
  });

  it.each([
    ['public-profile', 'Public profile'],
    ['analytics', 'Showcase analytics'],
  ])('renders the %s surface', async (surface, text) => {
    render(await showcase(surface));
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it.each([
    ['audience', DemoAudiencePage, 'Audience workspace'],
    ['founder-video', FounderDemoVideoPage, 'Founder recording'],
  ])('gives the static %s page its own Suspense', (_name, Page, text) => {
    const page = Page();
    expect(isValidElement(page) && page.type).toBe(Suspense);
    render(page);
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});

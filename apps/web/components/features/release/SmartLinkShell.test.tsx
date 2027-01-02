import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PublicSurfaceShell,
  PublicSurfaceStage,
} from '@/components/organisms/public-surface';
import { PROFILE_DRAWER_MENU_ITEM_CLASS } from '@/features/profile/profile-drawer-classes';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  SMART_LINK_MENU_ICON_CLASS,
  SmartLinkShell,
  useSmartLinkShare,
} from './SmartLinkShell';

vi.mock('next/image', () => ({
  default: (props: {
    readonly alt: string;
    readonly className?: string;
    readonly onLoad?: React.ReactEventHandler<HTMLImageElement>;
  }) => (
    <img alt={props.alt} className={props.className} onLoad={props.onLoad} />
  ),
}));

describe('SmartLinkShell', () => {
  it('keeps a decorative horizon instead of inventing cover art for a centered release', () => {
    const { container } = render(
      <SmartLinkShell artworkUrl={null} centeredRelease showMenuButton={false}>
        Listen
      </SmartLinkShell>
    );
    expect(container.querySelector('.release-horizon')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    expect(screen.queryByTestId('smart-link-artwork')).toBeNull();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('frames a book cover at 2:3 and keeps release art square', () => {
    const { rerender } = render(
      <SmartLinkShell
        artworkUrl='/images/demo/book-cover-1.png'
        artworkAlt='Signal Over Noise cover'
        artworkShape='book'
        showMenuButton={false}
      >
        Stores
      </SmartLinkShell>
    );

    const book = screen.getByTestId('smart-link-artwork');
    expect(book).toHaveAttribute('data-artwork-shape', 'book');
    expect(book).toHaveClass('aspect-2/3');
    expect(screen.getByAltText('Signal Over Noise cover')).toHaveClass(
      'object-cover'
    );

    rerender(
      <SmartLinkShell artworkUrl={null} showMenuButton={false}>
        Listen
      </SmartLinkShell>
    );
    const square = screen.getByTestId('smart-link-artwork');
    expect(square).not.toHaveAttribute('data-artwork-shape');
    expect(square).toHaveClass('aspect-square');
  });

  it('shrinks the cover on short screens only for pages that ask', () => {
    const compact = '[@media(max-height:759px)]:max-w-48';
    const { rerender } = render(
      <SmartLinkShell artworkUrl={null} showMenuButton={false} compactWhenShort>
        Listen
      </SmartLinkShell>
    );
    expect(screen.getByTestId('smart-link-artwork')).toHaveClass(compact);
    rerender(
      <SmartLinkShell artworkUrl={null} showMenuButton={false}>
        Listen
      </SmartLinkShell>
    );
    expect(screen.getByTestId('smart-link-artwork')).not.toHaveClass(compact);
  });

  it('centers the smart-link panel at every breakpoint and scopes full-card scrolling to smart links', () => {
    render(
      <>
        <SmartLinkShell artworkUrl={null} showMenuButton={false}>
          Smart-link service
        </SmartLinkShell>
        <PublicSurfaceShell>
          <PublicSurfaceStage>Other public content</PublicSurfaceStage>
        </PublicSurfaceShell>
      </>
    );

    const service = screen.getByText('Smart-link service');
    const otherContent = screen.getByText('Other public content');
    expect(service.closest('.profile-viewport')).toHaveClass('overflow-y-auto');
    expect(service.closest('main')?.firstElementChild).toHaveClass(
      'mx-auto',
      'md:max-h-none'
    );
    expect(otherContent.closest('.profile-viewport')).not.toHaveClass(
      'overflow-y-auto'
    );
    expect(otherContent.closest('main')?.firstElementChild).toHaveClass(
      'md:max-h-[min(920px,calc(100dvh-64px))]'
    );
  });

  it('expands the back and menu hit areas while preserving navigation and menu activation', async () => {
    const user = userEvent.setup();
    const onMenuOpen = vi.fn();
    render(
      <SmartLinkShell
        artworkUrl={null}
        returnHref='/testartist'
        onMenuOpen={onMenuOpen}
      >
        Listen
      </SmartLinkShell>
    );

    const back = screen.getByRole('link', { name: 'Back' });
    const menu = screen.getByRole('button', { name: 'Menu' });
    for (const control of [back, menu]) {
      expect(control).toHaveClass(
        'relative',
        'h-8',
        'w-8',
        'before:absolute',
        'before:h-11',
        'before:w-11',
        'before:left-1/2',
        'before:top-1/2',
        'before:-translate-x-1/2',
        'before:-translate-y-1/2'
      );
    }
    expect(back).toHaveAttribute('href', '/testartist');
    expect(menu).toHaveAttribute('aria-haspopup', 'dialog');
    await user.click(menu);
    expect(onMenuOpen).toHaveBeenCalledOnce();
  });

  it('puts the content on the page with no card around it', () => {
    render(
      <SmartLinkShell artworkUrl='/art.jpg' showMenuButton={false}>
        Listen
      </SmartLinkShell>
    );
    const panel = screen.getByRole('main').firstElementChild;
    expect(panel).not.toHaveClass('md:border');
    expect(panel).not.toHaveClass('bg-(--profile-content-bg)');
    expect(panel?.firstElementChild?.tagName).toBe('HEADER');
  });

  it('lights the page with one hue read from the loaded cover', () => {
    const pixels = Array.from({ length: 100 }, () => [40, 90, 200, 255]).flat();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
      getImageData: () => ({ data: pixels }),
    } as unknown as RenderingContext);
    render(
      <SmartLinkShell
        artworkUrl='/art.jpg'
        artworkAlt='Cover'
        showMenuButton={false}
      >
        Listen
      </SmartLinkShell>
    );
    const light = screen.getByTestId('smart-link-cover-light');
    expect(light).not.toHaveAttribute('data-hue');
    fireEvent.load(screen.getByRole('img', { name: 'Cover' }));
    const hue = Number(light.getAttribute('data-hue'));
    expect(hue).toBeGreaterThanOrEqual(210);
    expect(hue).toBeLessThanOrEqual(240);
    expect(light.style.getPropertyValue('--cover-hue')).toBe(String(hue));
  });

  it('falls back to a plain light when the cover pixels cannot be read', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => {
        throw new DOMException('tainted', 'SecurityError');
      }
    );
    render(
      <SmartLinkShell
        artworkUrl='/art.jpg'
        artworkAlt='Cover'
        showMenuButton={false}
      >
        Listen
      </SmartLinkShell>
    );
    fireEvent.load(screen.getByRole('img', { name: 'Cover' }));
    expect(screen.getByTestId('smart-link-cover-light')).toHaveAttribute(
      'data-hue',
      'none'
    );
  });

  it('fits hero artwork with contain instead of cropping it', () => {
    render(
      <SmartLinkShell
        artworkUrl='/art.jpg'
        artworkAlt='Never Say A Word artwork'
        artworkViewTransitionName='release-cover-never-say-a-word'
        showMenuButton={false}
      >
        Listen
      </SmartLinkShell>
    );
    const image = screen.getByRole('img', { name: 'Never Say A Word artwork' });
    expect(image).toHaveClass('object-contain');
    expect(image).not.toHaveClass('object-cover');
    // Cover stays in tree for shared-element ViewTransition (JOV-14244).
    expect(screen.getByTestId('smart-link-artwork')).toBeInTheDocument();
  });

  it('never renders text inside the art bounds in the below treatment (no text on text)', () => {
    const { container } = render(
      <SmartLinkShell
        artworkUrl='/art.jpg'
        artworkAlt='Never Say A Word artwork'
        showMenuButton={false}
        heroMeta={<h1>Never Say A Word</h1>}
      >
        Listen
      </SmartLinkShell>
    );
    const art = screen.getByTestId('smart-link-artwork');
    expect(art.textContent).toBe('');
    expect(art).not.toContainElement(
      screen.getByRole('heading', { level: 1, name: 'Never Say A Word' })
    );
    // No gradient or scrim may sit over square art either.
    expect(
      container.querySelector('[class*="bg-[linear-gradient"]')
    ).toBeNull();
  });

  it('uses the banned-icon-safe AudioLines glyph without artwork', () => {
    const { container } = render(
      <SmartLinkShell artworkUrl={null} showMenuButton={false}>
        Listen
      </SmartLinkShell>
    );

    const icon = container.querySelector('svg.lucide-audio-lines');
    expect(icon).toBeTruthy();
    expect(container.querySelector('svg.lucide-disc-3')).toBeNull();
  });

  it('uses the shared menu tokens and keeps the brand mark white over the noir stage', () => {
    expect(PROFILE_DRAWER_MENU_ITEM_CLASS).toContain('text-primary-token');
    expect(PROFILE_DRAWER_MENU_ITEM_CLASS).toContain(
      'active:bg-interactive-active'
    );
    expect(SMART_LINK_MENU_ICON_CLASS).toContain('text-secondary-token');
    expect(SMART_LINK_MENU_ICON_CLASS).toContain('size-5');
    render(
      <SmartLinkShell artworkUrl={null} showMenuButton={false}>
        Listen
      </SmartLinkShell>
    );
    expect(screen.getByTestId('smart-link-brand-mark')).toHaveClass(
      'text-on-media/48'
    );
  });

  it('renders the empty-artwork state without axe violations', async () => {
    const { container } = render(
      <SmartLinkShell artworkUrl={null} showMenuButton={false}>
        {null}
      </SmartLinkShell>
    );
    expect(screen.getByTestId('smart-link-artwork')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders a partial hero with only a title, then opens the menu, without axe violations', async () => {
    const user = userEvent.setup();
    const onMenuOpen = vi.fn();
    const { container } = render(
      <SmartLinkShell
        artworkUrl='/art.jpg'
        onMenuOpen={onMenuOpen}
        heroMeta={<h1>Never Say A Word</h1>}
      >
        Listen
      </SmartLinkShell>
    );
    expect(screen.queryByTestId('smart-link-back')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Menu' }));
    expect(onMenuOpen).toHaveBeenCalledOnce();
    await expectNoA11yViolations(container);
  });

  it('wraps a long title below the art without axe violations', async () => {
    const title =
      'Never Say A Word (Extended Club Mix featuring The Midnight Strings Orchestra)';
    const { container } = render(
      <SmartLinkShell
        artworkUrl='/art.jpg'
        returnHref='/tim'
        returnLabel='Back to Tim White and The Midnight Strings Orchestra'
        onMenuOpen={() => undefined}
        heroMeta={<h1>{title}</h1>}
      >
        Listen
      </SmartLinkShell>
    );
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByTestId('smart-link-artwork').textContent).toBe('');
    await expectNoA11yViolations(container);
  });

  it('renders in a right-to-left page without axe violations', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <SmartLinkShell
          artworkUrl='/art.jpg'
          returnHref='/tim'
          returnLabel='رجوع'
          onMenuOpen={() => undefined}
          heroMeta={<h1>لا تقل كلمة</h1>}
        >
          استمع الآن
        </SmartLinkShell>
      </div>
    );
    expect(screen.getByRole('link', { name: 'رجوع' })).toHaveAttribute(
      'href',
      '/tim'
    );
    await expectNoA11yViolations(container);
  });
});

describe('useSmartLinkShare', () => {
  const originalShare = navigator.share;
  const originalClipboard = navigator.clipboard;
  afterEach(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: originalShare,
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: originalClipboard,
    });
  });

  it('omits the key from visitor shares', async () => {
    const original = location.href;
    const share = vi.fn();
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: share,
    });
    try {
      history.replaceState(null, '', '/finch/song?key=private&utm_source=post');
      const { result } = renderHook(() => useSmartLinkShare('Song', 'Finch'));
      await result.current();
      expect(share).toHaveBeenCalledWith({
        title: 'Song — Finch',
        url: location.origin + '/finch/song?utm_source=post',
      });
    } finally {
      history.replaceState(null, '', original);
    }
  });
  it('closes the menu and uses the native share sheet when available', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: share,
    });
    const onClose = vi.fn();
    const { result } = renderHook(() =>
      useSmartLinkShare('Never Say A Word', 'Tim White', onClose)
    );
    await result.current();
    expect(onClose).toHaveBeenCalledOnce();
    expect(share).toHaveBeenCalledWith({
      title: 'Never Say A Word — Tim White',
      url: globalThis.location.href,
    });
  });

  it('copies the link without a share sheet and swallows a failed copy (no error UI)', async () => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: undefined,
    });
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const { result } = renderHook(() => useSmartLinkShare('T', 'A'));
    await expect(result.current()).resolves.toBeUndefined();
    expect(writeText).toHaveBeenCalledWith(globalThis.location.href);
  });
});

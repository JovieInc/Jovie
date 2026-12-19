import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarketingDisplayHeading } from './MarketingDisplayHeading';
import { measureMarketingDisplayInk } from './marketing-display-ink';

const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');

function installFonts(status: 'loaded' | 'unloaded') {
  const faces = [{ family: '"Satoshi"', status }];
  const fonts = Object.assign(new EventTarget(), {
    check: vi.fn(() => true),
    ready: Promise.resolve(),
    [Symbol.iterator]: () => faces.values(),
  });
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: fonts,
  });
  return fonts;
}

function canvasInk() {
  const context = {
    font: '',
    measureText: vi.fn(() => {
      const left = context.font.includes('"Satoshi"') ? -3 : 0;
      return {
        width: 32,
        actualBoundingBoxLeft: left,
        actualBoundingBoxRight: 26,
        actualBoundingBoxAscent: 25,
        actualBoundingBoxDescent: 0,
      };
    }),
  };
  return context;
}

function styleInk(element: HTMLElement) {
  element.style.direction = 'ltr';
  element.style.fontFamily = '"Satoshi", serif';
  element.style.fontSize = '40px';
  element.style.fontWeight = '680';
  element.style.fontStyle = 'normal';
}

afterEach(() => {
  if (originalFonts) {
    Object.defineProperty(document, 'fonts', originalFonts);
  } else {
    Reflect.deleteProperty(document, 'fonts');
  }
  vi.restoreAllMocks();
});

describe('MarketingDisplayHeading', () => {
  it('keeps the full text in the semantic heading before any font measurement', () => {
    render(
      <MarketingDisplayHeading as='h1'>Work in rhythm</MarketingDisplayHeading>
    );
    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Work in rhythm',
    });
    expect(heading).toHaveAttribute('data-marketing-display');
    expect(
      heading.querySelector('[data-marketing-display-measured]')
    ).toBeNull();
  });

  it('preserves the requested section hierarchy', () => {
    render(
      <MarketingDisplayHeading as='h2'>
        Find the right audience
      </MarketingDisplayHeading>
    );
    expect(
      screen.getByRole('heading', { level: 2, name: 'Find the right audience' })
    ).toBeInTheDocument();
  });

  it('applies loaded-font ink on readiness and clears it when a resize makes it unavailable', async () => {
    const fonts = installFonts('loaded');
    const context = canvasInk();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as unknown as CanvasRenderingContext2D
    );
    const { unmount } = render(
      <MarketingDisplayHeading as='h1'>
        Find the right fans
      </MarketingDisplayHeading>
    );
    const ink = screen.getByRole('heading').firstElementChild;
    if (!(ink instanceof HTMLElement)) throw new Error('missing heading ink');
    styleInk(ink);

    await waitFor(() => {
      expect(ink).toHaveAttribute('data-marketing-display-measured', 'true');
    });
    expect(ink.style.getPropertyValue('--marketing-display-ink-offset')).toBe(
      '-3px'
    );
    expect(context.measureText).toHaveBeenCalledWith('F');

    fonts.check.mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(ink).not.toHaveAttribute('data-marketing-display-measured');
    expect(ink.style.getPropertyValue('--marketing-display-ink-offset')).toBe(
      ''
    );
    fonts.check.mockReturnValue(true);
    act(() => {
      fonts.dispatchEvent(new Event('loadingdone'));
    });
    expect(ink).toHaveAttribute('data-marketing-display-measured', 'true');
    unmount();
    fonts.check.mockClear();
    window.dispatchEvent(new Event('resize'));
    fonts.dispatchEvent(new Event('loadingdone'));
    expect(fonts.check).not.toHaveBeenCalled();
  });

  it('does not mistake a positive font check or fallback glyph metrics for loaded display ink', () => {
    const ink = document.createElement('span');
    styleInk(ink);
    ink.textContent = 'F\u0301ans';
    const context = canvasInk();
    const canvas = context as unknown as CanvasRenderingContext2D;
    installFonts('unloaded');
    expect(measureMarketingDisplayInk(ink, canvas)).toBeNull();
    expect(context.measureText).not.toHaveBeenCalled();

    installFonts('loaded');
    expect(measureMarketingDisplayInk(ink, canvas)).toBe(-3);
    expect(context.measureText).toHaveBeenCalledWith('F\u0301');

    const fallbackMetrics = context.measureText();
    context.measureText.mockReturnValue(fallbackMetrics);
    expect(measureMarketingDisplayInk(ink, canvas)).toBeNull();

    const rtlInk = document.createElement('span');
    styleInk(rtlInk);
    rtlInk.style.direction = 'rtl';
    rtlInk.textContent = 'موسيقى';
    context.measureText.mockClear();
    expect(measureMarketingDisplayInk(rtlInk, canvas)).toBeNull();
    expect(context.measureText).not.toHaveBeenCalled();
  });

  it('forwards the heading id and marks the display size it renders', () => {
    const { container, unmount } = render(
      <MarketingDisplayHeading as='h1' id='smart-links-title' size='standard'>
        Find the right fans
      </MarketingDisplayHeading>
    );
    const heading = container.querySelector('h1');
    expect(heading).toHaveAttribute('id', 'smart-links-title');
    expect(heading).toHaveAttribute('data-marketing-display-size', 'standard');
    unmount();

    const plain = render(
      <MarketingDisplayHeading as='h2'>
        Find the right audience
      </MarketingDisplayHeading>
    );
    expect(plain.container.querySelector('h2')).not.toHaveAttribute(
      'data-marketing-display-size'
    );
  });
});

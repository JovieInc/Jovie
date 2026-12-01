import { describe, expect, it, vi } from 'vitest';

import { pinTranscriptToLatest } from '@/components/jovie/hooks/useStickToBottom';

describe('pinTranscriptToLatest', () => {
  it('prefers the onboarding AuthShell anchor so Reserve/Claim clears top-fade (ONB-27)', () => {
    const container = document.createElement('div');
    const anchor = document.createElement('div');
    anchor.setAttribute('data-onboarding-auth-anchor', '');
    const scrollIntoView = vi.fn();
    anchor.scrollIntoView = scrollIntoView;
    container.appendChild(anchor);
    let scrollTop = 0;
    Object.defineProperty(container, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    Object.defineProperty(container, 'scrollHeight', {
      configurable: true,
      get: () => 2000,
    });
    container.getBoundingClientRect = () =>
      ({
        top: 0,
        bottom: 500,
        left: 0,
        right: 400,
        width: 400,
        height: 500,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    pinTranscriptToLatest(container);
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: 'start',
      behavior: 'auto',
    });
    expect(scrollTop).toBe(0);

    container.replaceChildren();
    pinTranscriptToLatest(container);
    expect(scrollTop).toBe(2000);
  });

  it('nudges scroll so Send/Continue clears the composer after the start pin (ONB-94)', () => {
    const container = document.createElement('div');
    const anchor = document.createElement('div');
    anchor.setAttribute('data-onboarding-auth-anchor', '');
    anchor.scrollIntoView = vi.fn();
    const cta = document.createElement('button');
    cta.type = 'submit';
    cta.setAttribute('data-onboarding-auth-primary-cta', '');
    anchor.appendChild(cta);
    container.appendChild(anchor);

    let scrollTop = 40;
    Object.defineProperty(container, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    container.getBoundingClientRect = () =>
      ({
        top: 0,
        bottom: 400,
        left: 0,
        right: 400,
        width: 400,
        height: 400,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    // CTA bottom sits 48px below the scrollport (composer occlusion).
    cta.getBoundingClientRect = () =>
      ({
        top: 360,
        bottom: 448,
        left: 16,
        right: 384,
        width: 368,
        height: 88,
        x: 16,
        y: 360,
        toJSON: () => ({}),
      }) as DOMRect;

    pinTranscriptToLatest(container);

    // overflow = 448 - (400 - 8) = 56
    expect(scrollTop).toBe(96);
  });

  it('leaves scroll alone when the primary CTA already clears the scrollport', () => {
    const container = document.createElement('div');
    const anchor = document.createElement('div');
    anchor.setAttribute('data-onboarding-auth-anchor', '');
    anchor.scrollIntoView = vi.fn();
    const cta = document.createElement('button');
    cta.type = 'submit';
    cta.setAttribute('data-onboarding-auth-primary-cta', '');
    anchor.appendChild(cta);
    container.appendChild(anchor);

    let scrollTop = 12;
    Object.defineProperty(container, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    container.getBoundingClientRect = () =>
      ({
        top: 0,
        bottom: 500,
        left: 0,
        right: 400,
        width: 400,
        height: 500,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    cta.getBoundingClientRect = () =>
      ({
        top: 400,
        bottom: 440,
        left: 16,
        right: 384,
        width: 368,
        height: 40,
        x: 16,
        y: 400,
        toJSON: () => ({}),
      }) as DOMRect;

    pinTranscriptToLatest(container);
    expect(scrollTop).toBe(12);
  });
});

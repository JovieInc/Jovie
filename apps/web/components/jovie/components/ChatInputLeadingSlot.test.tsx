import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TooltipProvider } from '@jovie/ui';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetGestureBudget } from '@/components/organisms/o-presence/floating-composer';
import { OPresenceProvider } from '@/components/organisms/o-presence/OPresenceProvider';
import { PageComposerHost } from '@/components/organisms/o-presence/PageComposerHost';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ChatInputLeadingSlot } from './ChatInputLeadingSlot';

describe('ChatInputLeadingSlot', () => {
  it('shows the attach element only in the pill', () => {
    const attach = <button type='button'>Attach</button>;
    const view = render(
      <ChatInputLeadingSlot placement='pill' attach={attach} />
    );
    expect(screen.getByRole('button', { name: 'Attach' })).toBeVisible();
    expect(view.container.querySelectorAll('button')).toHaveLength(1);
    view.rerender(<ChatInputLeadingSlot placement='field' attach={attach} />);
    expect(screen.queryByRole('button', { name: 'Attach' })).toBeNull();
  });

  it('draws no O anchor outside a page composer', async () => {
    const view = render(<ChatInputLeadingSlot placement='field' />);
    expect(view.container.querySelector('[data-o-anchor]')).toBeNull();
    await expectNoA11yViolations(view.container);
  });

  it('keeps the decorative anchor out of the tab order (JOV-15001)', async () => {
    const view = render(hosted(false));
    const anchor = view.container.querySelector('[data-o-anchor="composer"]');
    expect(anchor).not.toBeNull();
    // aria-hidden content must never be a focus stop: the tooltip trigger
    // would otherwise make it tabbable with tabindex="0".
    expect(anchor).toHaveAttribute('aria-hidden', 'true');
    expect(anchor).toHaveAttribute('tabindex', '-1');
    await expectNoA11yViolations(view.container);
  });

  it('centers the 28px mark in the standard control slot', () => {
    const view = render(hosted(false));
    const anchor = view.container.querySelector('[data-o-anchor="composer"]');
    expect(anchor?.parentElement).toHaveClass(
      'size-8',
      'items-center',
      'justify-center'
    );
    expect(anchor?.querySelector('[data-brand-mark-size]')).toHaveAttribute(
      'data-brand-mark-size',
      '28'
    );
  });
});

const hosted = (replyPending: boolean) => (
  <TooltipProvider>
    <OPresenceProvider>
      <PageComposerHost replyPending={replyPending}>
        <textarea aria-label='message' />
        <ChatInputLeadingSlot placement='field' />
      </PageComposerHost>
    </OPresenceProvider>
  </TooltipProvider>
);
const glyph = () => document.querySelector('[data-o-glyph]');
/**
 * jsdom has no AnimationEvent, so React listens for the webkit-prefixed name;
 * send both with the one field the handlers read.
 */
function endAnimation(target: Element, animationName: string) {
  for (const type of ['animationend', 'webkitAnimationEnd']) {
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, 'animationName', { value: animationName });
    act(() => void target.dispatchEvent(event));
  }
}

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe('Breath: one cycle when a reply is pending', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetGestureBudget();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('plays once on the pending edge and is over by 2.6 s', () => {
    const view = render(hosted(false));
    expect(glyph()).not.toHaveAttribute('data-breathing');
    view.rerender(hosted(true));
    expect(glyph()).toHaveAttribute('data-breathing', 'true');
    advance(2599);
    // Still pending, still the one cycle: it never restarts on its own.
    advance(1);
    expect(glyph()).not.toHaveAttribute('data-breathing');
    advance(30_000);
    expect(glyph()).not.toHaveAttribute('data-breathing');
  });

  it('clears when the animation ends', () => {
    const view = render(hosted(false));
    view.rerender(hosted(true));
    endAnimation(glyph() as Element, 'chat-input-o-breath');
    expect(glyph()).not.toHaveAttribute('data-breathing');
  });

  it('is not played by a reply that is already pending on mount', () => {
    render(hosted(true));
    expect(glyph()).not.toHaveAttribute('data-breathing');
  });

  it('plays while the composer text field has focus (its one exception)', () => {
    const view = render(hosted(false));
    (screen.getByLabelText('message') as HTMLTextAreaElement).focus();
    view.rerender(hosted(true));
    expect(glyph()).toHaveAttribute('data-breathing', 'true');
  });

  it('respects the 2 s gesture budget', () => {
    const view = render(hosted(false));
    view.rerender(hosted(true));
    advance(2600);
    view.rerender(hosted(false));
    view.rerender(hosted(true));
    // 2.6 s have passed since the first Breath, so the budget is open again.
    expect(glyph()).toHaveAttribute('data-breathing', 'true');
    advance(2600);
    view.rerender(hosted(false));
    advance(100);
    view.rerender(hosted(true));
    expect(glyph()).toHaveAttribute('data-breathing', 'true');
  });

  it('plays nothing under reduced motion and spends no budget', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      query =>
        ({
          matches: query.includes('prefers-reduced-motion'),
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList
    );
    const view = render(hosted(false));
    view.rerender(hosted(true));
    expect(glyph()).not.toHaveAttribute('data-breathing');
  });

  it('draws one cycle of 1 to 1.03 to 1 on the orbit token, scale only', () => {
    const css = readFileSync(
      join(__dirname, 'ChatInputLeadingSlot.css'),
      'utf8'
    );
    const rule = css.slice(css.indexOf('[data-breathing'));
    expect(rule).toContain('var(--duration-o-orbit)');
    expect(rule).toMatch(/animation:[^;]*\b1\b[^;]*;/s);
    const keyframes = css.slice(css.indexOf('@keyframes chat-input-o-breath'));
    expect(keyframes.split('@media')[0]).toMatch(/scale\(1\.03\)/);
    expect(keyframes.split('@media')[0]).not.toMatch(
      /translate|rotate|opacity|filter/
    );
    expect(css).toMatch(
      /prefers-reduced-motion[\s\S]*\[data-breathing[\s\S]*animation: none/
    );
  });

  it('is idle for 30 s without input: nothing animates, no ambient listener', () => {
    const doc = vi.spyOn(document, 'addEventListener');
    const win = vi.spyOn(window, 'addEventListener');
    render(hosted(false));
    advance(30_000);
    expect(glyph()).not.toHaveAttribute('data-breathing');
    const ambient = [...doc.mock.calls, ...win.mock.calls]
      .map(call => call[0])
      .filter(type => /pointermove|mousemove|blur|focus/.test(String(type)));
    expect(ambient).toEqual([]);
  });
});

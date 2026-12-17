import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ActionDialFixture as Fixture,
  ACTION_DIAL_MANY as MANY,
  mockActionDialMotion as mockMotion,
  ACTION_DIAL_OPTIONS as OPTIONS,
  actionDialTouch as touch,
} from '@/tests/unit/release/ActionDial.test-helpers';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ActionDial, DIAL_HINT_SEEN_KEY } from './ActionDial';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const status = () => screen.getByRole('status').textContent;
const link = () => screen.getByRole('link', { name: /^Stream Now with/ });

describe('ActionDial provider picker', () => {
  it('has one primary link and a named, visible selector with immediate keyboard selection', async () => {
    const onSelect = vi.fn();
    const onActivate = vi.fn();
    const { container } = render(
      <ActionDial
        layout='picker'
        options={OPTIONS}
        selectedId='spotify'
        actionLabel='Stream Now'
        groupLabel='Choose a streaming service'
        onSelect={onSelect}
        onActivate={onActivate}
      />
    );
    const listbox = screen.getByRole('listbox', {
      name: 'Choose a streaming service',
    });
    expect(listbox).toHaveAccessibleDescription(
      'Use the Up and Down arrow keys to change services.'
    );
    expect(screen.getByRole('option', { selected: true })).toHaveStyle({
      opacity: '1',
    });
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(
      screen.queryByTestId('action-dial-selection')
    ).not.toBeInTheDocument();
    listbox.focus();
    fireEvent.keyDown(listbox, { key: 'ArrowDown' });
    expect(listbox).toHaveFocus();
    expect(listbox).toHaveAttribute(
      'aria-activedescendant',
      screen.getByRole('option', { selected: true }).id
    );
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('apple');
    expect(link()).toHaveAttribute('href', 'https://music.apple.com/song');
    expect(link()).toHaveAccessibleName('Stream Now with Apple Music');
    fireEvent.click(link());
    expect(onActivate).toHaveBeenCalledExactlyOnceWith('apple');
    await expectNoA11yViolations(container);
  });

  it('does not put a wheel on a single-provider action', () => {
    render(
      <ActionDial
        layout='picker'
        options={OPTIONS.slice(0, 1)}
        selectedId='spotify'
        actionLabel='Stream Now'
        groupLabel='Choose a streaming service'
        onSelect={vi.fn()}
      />
    );
    expect(link()).toHaveAttribute('href', 'https://open.spotify.com/song');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});

describe('ActionDial semantics', () => {
  it('is a labelled listbox with positional options and an activedescendant', async () => {
    const { container } = render(<Fixture options={MANY} />);
    const listbox = screen.getByRole('listbox', {
      name: 'Choose a streaming service',
    });
    const selected = screen.getByRole('option', { selected: true });
    expect(selected).toHaveAttribute('aria-posinset', '1');
    expect(selected).toHaveAttribute('aria-setsize', '100');
    expect(listbox).toHaveAttribute('aria-activedescendant', selected.id);
    expect(listbox).toHaveAttribute('tabindex', '0');
    expect(
      screen.getByRole('group', { name: 'Choose a streaming service' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
  it('windows 100 options to a handful of rows', () => {
    render(<Fixture options={MANY} />);
    const rows = screen.getAllByRole('option');
    expect(rows.length).toBeLessThanOrEqual(11);
    expect(rows.length).toBeGreaterThanOrEqual(6);
    expect(screen.getByTestId('action-dial-icon-d1')).toBeInTheDocument();
    expect(
      screen.queryByTestId('action-dial-icon-d50')
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('action-dial-icon-track')).toHaveClass(
      'h-7',
      'w-7'
    );
  });
  it('announces the settled selection politely', async () => {
    mockMotion(true);
    render(<Fixture />);
    expect(status()).toBe('Spotify selected');
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'ArrowDown' });
    await waitFor(() => expect(status()).toBe('Apple Music selected'));
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
  });
  it('centers the release action without changing the shared default dial', () => {
    const props = {
      options: OPTIONS,
      selectedId: 'spotify',
      actionLabel: 'Stream Now',
      groupLabel: 'Choose a streaming service',
      onSelect: vi.fn(),
    };
    const { rerender } = render(<ActionDial {...props} releaseReel />);
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(link().parentElement).toHaveClass('top-1/2', '-translate-y-1/2');
    expect(link()).toHaveClass('min-h-11');
    expect(screen.getByRole('option', { name: 'Apple Music' })).toHaveStyle({
      transform: 'translate3d(0, 56px, 0) scale(1)',
    });

    rerender(<ActionDial {...props} />);
    expect(link().parentElement).toHaveClass('top-20');
    expect(link().parentElement).not.toHaveClass('-translate-y-1/2');
  });
  it('keeps the Stream Now link on the centered service', async () => {
    mockMotion(true);
    render(<Fixture />);
    expect(link()).toHaveAttribute('href', 'https://open.spotify.com/song');
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'End' });
    await waitFor(() =>
      expect(link()).toHaveAttribute('href', 'https://deezer.com/song')
    );
    expect(link()).toHaveAttribute('aria-label', 'Stream Now with Deezer');
  });
});

describe('ActionDial keyboard', () => {
  it('moves with arrows, Home, End and paging, clamped at the ends', async () => {
    mockMotion(true);
    const onSelect = vi.fn();
    render(<Fixture options={MANY} onSelect={onSelect} />);
    const listbox = screen.getByRole('listbox');
    fireEvent.keyDown(listbox, { key: 'ArrowDown' });
    expect(onSelect).toHaveBeenLastCalledWith('d2');
    fireEvent.keyDown(listbox, { key: 'ArrowUp' });
    expect(onSelect).toHaveBeenLastCalledWith('d1');
    fireEvent.keyDown(listbox, { key: 'ArrowUp' });
    expect(link()).toHaveAttribute('href', 'https://example.com/1');
    fireEvent.keyDown(listbox, { key: 'PageDown' });
    expect(onSelect).toHaveBeenLastCalledWith('d6');
    fireEvent.keyDown(listbox, { key: 'PageUp' });
    expect(onSelect).toHaveBeenLastCalledWith('d1');
    fireEvent.keyDown(listbox, { key: 'End' });
    expect(onSelect).toHaveBeenLastCalledWith('d100');
    fireEvent.keyDown(listbox, { key: 'ArrowDown' });
    expect(onSelect).toHaveBeenLastCalledWith('d100');
    fireEvent.keyDown(listbox, { key: 'Home' });
    expect(onSelect).toHaveBeenLastCalledWith('d1');
  });
  it('ticks the selection haptic for each item crossed', async () => {
    mockMotion(true);
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: vibrate,
    });
    render(<Fixture />);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'ArrowDown' });
    expect(vibrate).toHaveBeenCalledWith([5]);
  });
});

describe('ActionDial touch', () => {
  it('follows a slow drag and settles on the nearest item', async () => {
    mockMotion(true);
    const onSelect = vi.fn();
    render(<Fixture onSelect={onSelect} />);
    const dial = screen.getByTestId('action-dial');
    touch(dial, 'pointerdown', 200, 0);
    touch(dial, 'pointermove', 170, 100);
    touch(dial, 'pointermove', 140, 200);
    expect(Number(dial.getAttribute('data-position'))).toBeCloseTo(60 / 52, 2);
    touch(dial, 'pointermove', 138, 500);
    touch(dial, 'pointerup', 138, 600);
    expect(onSelect).toHaveBeenCalledWith('apple');
    expect(dial.getAttribute('data-position')).toBe('1');
  });
  it('flings far through a long list', () => {
    mockMotion(true);
    const onSelect = vi.fn();
    render(<Fixture options={MANY} onSelect={onSelect} />);
    const dial = screen.getByTestId('action-dial');
    touch(dial, 'pointerdown', 200, 0);
    for (let i = 1; i <= 8; i++)
      touch(dial, 'pointermove', 200 - i * 20, i * 10);
    touch(dial, 'pointerup', 40, 82);
    const id = onSelect.mock.calls.at(-1)?.[0] as string;
    expect(Number(id.slice(1))).toBeGreaterThan(10);
  });
  it('rubber-bands past the first item and returns', () => {
    mockMotion(true);
    const onSelect = vi.fn();
    render(<Fixture onSelect={onSelect} />);
    const dial = screen.getByTestId('action-dial');
    touch(dial, 'pointerdown', 100, 0);
    touch(dial, 'pointermove', 300, 100);
    const shown = Number(dial.getAttribute('data-position'));
    expect(shown).toBeLessThan(0);
    expect(shown).toBeGreaterThan(-2);
    touch(dial, 'pointermove', 300, 400);
    touch(dial, 'pointerup', 300, 500);
    expect(dial.getAttribute('data-position')).toBe('0');
    expect(onSelect).not.toHaveBeenCalled();
  });
  it('stops momentum on touch and does not activate what it lands on', async () => {
    const onActivate = vi.fn();
    mockMotion(false);
    render(<Fixture options={MANY} onActivate={onActivate} />);
    const dial = screen.getByTestId('action-dial');
    touch(dial, 'pointerdown', 200, 0);
    for (let i = 1; i <= 8; i++)
      touch(dial, 'pointermove', 200 - i * 20, i * 10);
    touch(dial, 'pointerup', 40, 82);
    await waitFor(() =>
      expect(dial.getAttribute('data-state')).toBe('release')
    );
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 120));
    });
    touch(dial, 'pointerdown', 150, performance.now() - 1000);
    const frozen = dial.getAttribute('data-position');
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 150));
    });
    expect(dial.getAttribute('data-position')).toBe(frozen);
    expect(dial.getAttribute('data-state')).toBe('drag');
    touch(dial, 'pointerup', 150, performance.now() - 1000);
    fireEvent.click(link());
    expect(onActivate).not.toHaveBeenCalled();
  });
  it('selects an adjacent row on tap', async () => {
    mockMotion(true);
    const onSelect = vi.fn();
    render(<Fixture onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('option', { name: 'Apple Music' }));
    expect(onSelect).toHaveBeenCalledWith('apple');
  });
  it('activates the centered service from the Stream Now link', () => {
    mockMotion(true);
    const onActivate = vi.fn();
    render(<Fixture onActivate={onActivate} />);
    fireEvent.click(link());
    expect(onActivate).toHaveBeenCalledWith('spotify');
  });
  it('lets a drag begin on the Stream Now link without activating it', () => {
    mockMotion(true);
    const onActivate = vi.fn();
    render(<Fixture onActivate={onActivate} />);
    const dial = screen.getByTestId('action-dial');
    touch(link(), 'pointerdown', 110, 0);
    touch(link(), 'pointermove', 50, 100);
    touch(link(), 'pointerup', 50, 200);
    fireEvent.click(link());
    expect(onActivate).not.toHaveBeenCalled();
    expect(dial.getAttribute('data-position')).not.toBe('0');
  });
});

describe('ActionDial wheel', () => {
  it('registers a non-passive wheel listener and steps one item per notch', () => {
    mockMotion(true);
    const add = vi.spyOn(HTMLElement.prototype, 'addEventListener');
    const onSelect = vi.fn();
    render(<Fixture options={MANY} onSelect={onSelect} />);
    const calls = add.mock.calls.filter(([type]) => type === 'wheel');
    expect(
      calls.some(
        call =>
          (call[2] as AddEventListenerOptions | undefined)?.passive === false
      )
    ).toBe(true);
    const dial = screen.getByTestId('action-dial');
    const notch = new WheelEvent('wheel', {
      deltaY: 100,
      bubbles: true,
      cancelable: true,
    });
    dial.dispatchEvent(notch);
    expect(notch.defaultPrevented).toBe(true);
    expect(onSelect).toHaveBeenLastCalledWith('d2');
  });
});

describe('ActionDial first-use hint', () => {
  const hint = () => screen.getByTestId('action-dial-hint');

  it('shows on first visit with a screen-reader description', async () => {
    mockMotion(true);
    render(<Fixture />);
    await waitFor(() => expect(hint()).toHaveAttribute('data-visible', 'true'));
    expect(screen.getByRole('listbox')).toHaveAccessibleDescription(
      /Swipe to switch/
    );
    expect(hint()).toHaveAttribute('aria-hidden', 'true');
  });
  it('hides after keyboard use and stays hidden on a fresh mount', async () => {
    mockMotion(true);
    const first = render(<Fixture />);
    await waitFor(() => expect(hint()).toHaveAttribute('data-visible', 'true'));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'ArrowDown' });
    expect(hint()).toHaveAttribute('data-visible', 'false');
    expect(localStorage.getItem(DIAL_HINT_SEEN_KEY)).toBe('1');
    first.unmount();
    render(<Fixture />);
    await act(async () => {});
    expect(hint()).toHaveAttribute('data-visible', 'false');
    expect(screen.getByRole('listbox')).toHaveAccessibleDescription(
      /Swipe to switch/
    );
  });
  it('hides after a swipe', async () => {
    mockMotion(true);
    render(<Fixture />);
    await waitFor(() => expect(hint()).toHaveAttribute('data-visible', 'true'));
    const dial = screen.getByTestId('action-dial');
    touch(dial, 'pointerdown', 200, 0);
    touch(dial, 'pointermove', 190, 50);
    expect(hint()).toHaveAttribute('data-visible', 'false');
  });
  it('is not retired by a plain tap on Stream Now', async () => {
    mockMotion(true);
    render(<Fixture />);
    await waitFor(() => expect(hint()).toHaveAttribute('data-visible', 'true'));
    fireEvent.click(link());
    expect(hint()).toHaveAttribute('data-visible', 'true');
  });
  it('survives blocked storage', async () => {
    mockMotion(true);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    render(<Fixture />);
    await waitFor(() => expect(hint()).toHaveAttribute('data-visible', 'true'));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'ArrowDown' });
    expect(hint()).toHaveAttribute('data-visible', 'false');
  });
  it('plays one nudge on first view, none under reduced motion', async () => {
    mockMotion(false);
    const animate = vi.fn();
    HTMLElement.prototype.animate = animate;
    const first = render(<Fixture />);
    await waitFor(() => expect(animate).toHaveBeenCalledTimes(1));
    cleanupAnimate();
    first.unmount();
    localStorage.clear();
    mockMotion(true);
    const none = vi.fn();
    HTMLElement.prototype.animate = none;
    render(<Fixture />);
    await waitFor(() => expect(hint()).toHaveAttribute('data-visible', 'true'));
    expect(none).not.toHaveBeenCalled();
    cleanupAnimate();
  });
});

function cleanupAnimate() {
  // @ts-expect-error jsdom has no Element.animate; restore that.
  delete HTMLElement.prototype.animate;
}

describe('ActionDial edge cases', () => {
  it('renders nothing without options so the host owns the fallback', () => {
    const { container } = render(
      <ActionDial
        options={[]}
        selectedId=''
        onSelect={vi.fn()}
        actionLabel='Stream Now'
        groupLabel='Choose a streaming service'
      />
    );
    expect(container).toBeEmptyDOMElement();
  });
  it('shows a lone service without a reel or listbox', async () => {
    const { container } = render(
      <ActionDial
        options={OPTIONS.slice(0, 1)}
        selectedId='spotify'
        onSelect={vi.fn()}
        actionLabel='Stream Now'
        groupLabel='Choose a streaming service'
        hint={null}
      />
    );
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('action-dial-icon-track')
    ).not.toBeInTheDocument();
    expect(link()).toHaveAttribute('href', 'https://open.spotify.com/song');
    expect(screen.queryByText(/Swipe to switch/)).not.toBeInTheDocument();
    expect(screen.getByTestId('action-dial-selection')).toHaveTextContent(
      'Spotify'
    );
    await expectNoA11yViolations(container);
  });
  it('shows no hint for a lone service when the host passes none', () => {
    render(
      <ActionDial
        options={OPTIONS.slice(0, 1)}
        selectedId='spotify'
        onSelect={vi.fn()}
        actionLabel='Stream Now'
        groupLabel='G'
        hint={null}
      />
    );
    expect(screen.queryByText(/Swipe to switch/)).not.toBeInTheDocument();
    expect(link()).toHaveAttribute('href', 'https://open.spotify.com/song');
  });
  it('follows an externally changed selection without a haptic', async () => {
    mockMotion(true);
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: vibrate,
    });
    const view = render(
      <ActionDial
        options={OPTIONS}
        selectedId='spotify'
        onSelect={vi.fn()}
        actionLabel='Stream Now'
        groupLabel='G'
      />
    );
    view.rerender(
      <ActionDial
        options={OPTIONS}
        selectedId='deezer'
        onSelect={vi.fn()}
        actionLabel='Stream Now'
        groupLabel='G'
      />
    );
    await waitFor(() =>
      expect(link()).toHaveAttribute('aria-label', 'Stream Now with Deezer')
    );
    expect(vibrate).not.toHaveBeenCalled();
    expect(
      screen.getByTestId('action-dial').getAttribute('data-position')
    ).toBe('2');
  });
});

describe('ActionDial preferred state', () => {
  it('shows Remembered when preferred is centered and keeps row metadata', () => {
    mockMotion(true);
    const props = {
      options: OPTIONS,
      onSelect: vi.fn(),
      actionLabel: 'Stream Now',
      groupLabel: 'G',
    };
    const { rerender } = render(
      <ActionDial {...props} selectedId='apple' preferredId='apple' />
    );
    expect(screen.getByTestId('action-dial-selection')).toHaveTextContent(
      'Remembered'
    );
    rerender(
      <ActionDial {...props} selectedId='spotify' preferredId='deezer' />
    );
    expect(screen.getByRole('option', { name: 'Deezer' })).toHaveAttribute(
      'data-preferred',
      'true'
    );
  });
});

describe('ActionDial label centring', () => {
  it('keeps the docked layout label centred with its icon pinned aside', () => {
    render(<Fixture />);
    const row = within(screen.getByRole('option', { name: 'Apple Music' }));
    expect(row.getByText('Apple Music')).toHaveClass('text-center');
    expect(row.getByText('Apple icon').parentElement).toHaveClass(
      'absolute',
      'inset-y-0',
      'left-4',
      'my-auto'
    );
  });
});

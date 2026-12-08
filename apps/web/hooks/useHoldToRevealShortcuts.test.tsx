import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHoldToRevealShortcuts } from './useHoldToRevealShortcuts';

function Shell() {
  const ref = useRef<HTMLDivElement>(null);
  const revealed = useHoldToRevealShortcuts(ref);
  return (
    <>
      <button type='button'>Outside</button>
      <div ref={ref}>
        <button type='button'>Inside</button>
        <input aria-label='Title' />
        <div contentEditable suppressContentEditableWarning>
          <span>Editor</span>
        </div>
        <output>{revealed ? 'Revealed' : 'Rest'}</output>
      </div>
    </>
  );
}

const chord = { key: 'p', ctrlKey: true };
const keyTarget = () => screen.getByRole('button', { name: 'Inside' });
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('useHoldToRevealShortcuts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    render(<Shell />);
  });
  afterEach(() => vi.useRealTimers());

  it('suppresses Print, reveals at 1500 ms, and ignores repeats', () => {
    expect(fireEvent.keyDown(keyTarget(), chord)).toBe(false);
    advance(1499);
    expect(screen.getByText('Rest')).toBeInTheDocument();
    expect(fireEvent.keyDown(keyTarget(), { ...chord, repeat: true })).toBe(
      false
    );
    advance(1);
    expect(screen.getByText('Revealed')).toBeInTheDocument();
    fireEvent.keyUp(keyTarget(), { key: 'Control' });
    expect(screen.getByText('Rest')).toBeInTheDocument();
    fireEvent.keyDown(keyTarget(), { ...chord, repeat: true });
    advance(1500);
    expect(screen.getByText('Rest')).toBeInTheDocument();
  });

  it('cancels a Cmd+P tap on release of P', () => {
    expect(fireEvent.keyDown(keyTarget(), { key: 'p', metaKey: true })).toBe(
      false
    );
    fireEvent.keyUp(keyTarget(), { key: 'p', metaKey: true });
    advance(1500);
    expect(screen.getByText('Rest')).toBeInTheDocument();
  });

  it.each([
    ['blur', () => fireEvent.blur(window)],
    ['pointerdown', () => fireEvent.pointerDown(keyTarget())],
    ['another key', () => fireEvent.keyDown(keyTarget(), { key: 'x' })],
    ['IME composition', () => fireEvent.compositionStart(keyTarget())],
    [
      'a composing key',
      () => fireEvent.keyDown(keyTarget(), { ...chord, isComposing: true }),
    ],
    [
      'hidden visibility',
      () => {
        const hidden = vi
          .spyOn(document, 'hidden', 'get')
          .mockReturnValue(true);
        fireEvent(document, new Event('visibilitychange'));
        hidden.mockRestore();
      },
    ],
  ] as const)('cancels a pending or active reveal on %s', (_name, cancel) => {
    fireEvent.keyDown(keyTarget(), chord);
    advance(1000);
    cancel();
    advance(500);
    expect(screen.getByText('Rest')).toBeInTheDocument();
    fireEvent.keyDown(keyTarget(), chord);
    advance(1500);
    expect(screen.getByText('Revealed')).toBeInTheDocument();
    cancel();
    expect(screen.getByText('Rest')).toBeInTheDocument();
  });

  it('leaves editors, extra modifiers and keys outside the shell untouched', () => {
    const editor = screen.getByText('Editor');
    Object.defineProperty(editor.parentElement, 'contentEditable', {
      value: 'true',
    });
    for (const target of [
      screen.getByRole('button', { name: 'Outside' }),
      screen.getByRole('textbox', { name: 'Title' }),
      editor,
    ]) {
      expect(fireEvent.keyDown(target, chord)).toBe(true);
    }
    expect(fireEvent.keyDown(keyTarget(), { ...chord, shiftKey: true })).toBe(
      true
    );
    expect(fireEvent.keyDown(keyTarget(), { ...chord, metaKey: true })).toBe(
      true
    );
    advance(1500);
    expect(screen.getByText('Rest')).toBeInTheDocument();
  });
});

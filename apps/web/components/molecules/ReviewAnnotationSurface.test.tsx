import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  normalizeClientPoint,
  ReviewAnnotationSurface,
  stepPoint,
} from './ReviewAnnotationSurface';

function frame(overrides: Partial<DOMRect> = {}): DOMRect {
  return {
    left: 0,
    top: 0,
    width: 200,
    height: 100,
    right: 200,
    bottom: 100,
    x: 0,
    y: 0,
    toJSON: () => ({}),
    ...overrides,
  } as DOMRect;
}

function surface() {
  const node = screen.getByTestId('annotation-surface');
  vi.spyOn(node, 'getBoundingClientRect').mockReturnValue(frame());
  return node;
}

describe('ReviewAnnotationSurface', () => {
  it('maps the box corners and centre to image space', () => {
    expect(normalizeClientPoint(frame(), 0, 0)).toEqual([0, 0]);
    expect(normalizeClientPoint(frame(), 200, 100)).toEqual([1, 1]);
    expect(normalizeClientPoint(frame(), 100, 50)).toEqual([0.5, 0.5]);
  });

  it('maps a frame that is offset inside the page', () => {
    const offset = frame({ left: 40, top: 20 });
    expect(normalizeClientPoint(offset, 40, 20)).toEqual([0, 0]);
    expect(normalizeClientPoint(offset, 140, 70)).toEqual([0.5, 0.5]);
    expect(normalizeClientPoint(offset, 240, 120)).toEqual([1, 1]);
  });

  it('clamps a pointer that leaves the image', () => {
    expect(normalizeClientPoint(frame(), -30, 400)).toEqual([0, 1]);
    expect(normalizeClientPoint(frame(), 900, -5)).toEqual([1, 0]);
  });

  it('has no mapping when the frame has no measurable box', () => {
    expect(normalizeClientPoint(null, 10, 10)).toBeNull();
    expect(normalizeClientPoint(frame({ width: 0 }), 10, 10)).toBeNull();
  });

  it('steps the cursor by the arrow step and clamps at the edges', () => {
    expect(stepPoint([0.5, 0.5], 'ArrowRight')).toEqual([0.52, 0.5]);
    expect(stepPoint([0.5, 0.5], 'ArrowUp', 0.1)).toEqual([0.5, 0.4]);
    expect(stepPoint([0, 1], 'ArrowLeft')).toEqual([0, 1]);
    expect(stepPoint([0.5, 0.5], 'Enter')).toBeNull();
  });

  it('reports pointer phases in normalized space', () => {
    const onPointer = vi.fn();
    render(
      <ReviewAnnotationSurface
        ariaLabel='Annotate capture'
        aspectRatio='1280 / 720'
        testId='annotation-surface'
        onPointer={onPointer}
      >
        <img alt='' />
      </ReviewAnnotationSurface>
    );
    const node = surface();

    fireEvent.pointerDown(node, { clientX: 20, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(node, { clientX: 200, clientY: 100, pointerId: 1 });

    expect(onPointer).toHaveBeenNthCalledWith(1, 'down', [0.1, 0.1]);
    expect(onPointer).toHaveBeenNthCalledWith(2, 'up', [1, 1]);
  });

  it('places at the keyboard cursor and moves it with arrows', () => {
    const onActivate = vi.fn();
    const onCursorMove = vi.fn();
    render(
      <ReviewAnnotationSurface
        ariaLabel='Annotate capture'
        aspectRatio='1280 / 720'
        testId='annotation-surface'
        onActivate={onActivate}
        onCursorMove={onCursorMove}
      >
        <img alt='' />
      </ReviewAnnotationSurface>
    );
    const node = surface();
    node.focus();

    fireEvent.keyDown(node, { key: 'ArrowRight' });
    fireEvent.keyDown(node, { key: 'ArrowDown', shiftKey: true });
    fireEvent.keyDown(node, { key: 'Enter' });

    expect(onCursorMove).toHaveBeenNthCalledWith(1, [0.52, 0.5]);
    expect(onCursorMove).toHaveBeenNthCalledWith(2, [0.52, 0.6]);
    expect(onActivate).toHaveBeenLastCalledWith([0.52, 0.6]);
  });

  it('switches tools with P and D', () => {
    const onToolKey = vi.fn();
    render(
      <ReviewAnnotationSurface
        ariaLabel='Annotate capture'
        aspectRatio='1280 / 720'
        testId='annotation-surface'
        onToolKey={onToolKey}
      >
        <img alt='' />
      </ReviewAnnotationSurface>
    );
    const node = surface();

    fireEvent.keyDown(node, { key: 'd' });
    fireEvent.keyDown(node, { key: 'p' });

    expect(onToolKey).toHaveBeenNthCalledWith(1, 'draw');
    expect(onToolKey).toHaveBeenNthCalledWith(2, 'pin');
  });

  it('ignores pointer and keyboard input when disabled, and leaves the tab order', () => {
    const onPointer = vi.fn();
    const onActivate = vi.fn();
    render(
      <ReviewAnnotationSurface
        ariaLabel='Annotate capture'
        aspectRatio='1280 / 720'
        testId='annotation-surface'
        disabled
        onPointer={onPointer}
        onActivate={onActivate}
      >
        <img alt='' />
      </ReviewAnnotationSurface>
    );
    const node = surface();

    fireEvent.pointerDown(node, { clientX: 20, clientY: 10, pointerId: 1 });
    fireEvent.keyDown(node, { key: 'Enter' });

    expect(onPointer).not.toHaveBeenCalled();
    expect(onActivate).not.toHaveBeenCalled();
    expect(node).toBeDisabled();
    expect(node).not.toHaveAttribute('tabindex');
  });

  it('keeps full-bleed image geometry: the frame is the image box', () => {
    render(
      <ReviewAnnotationSurface
        ariaLabel='Annotate capture'
        aspectRatio='1280 / 720'
        testId='annotation-surface'
      >
        <img alt='' />
      </ReviewAnnotationSurface>
    );
    const node = surface();

    expect(node).toHaveStyle({ aspectRatio: '1280 / 720' });
    expect(node.className).toContain('w-full');
    expect(node.className).toContain('overflow-hidden');
    expect(node.className).not.toContain('rounded-full');
    // A button reset only: the frame must add no inner padding of its own.
    expect(node.className).toContain('p-0');
    expect(node.className).not.toContain('before:');
  });

  it('has no a11y violations while interactive', async () => {
    const { container } = render(
      <ReviewAnnotationSurface
        ariaLabel='Annotate capture'
        aspectRatio='1280 / 720'
        testId='annotation-surface'
      >
        <img alt='Capture A' src='/capture.png' width={1280} height={720} />
      </ReviewAnnotationSurface>
    );
    await expectNoA11yViolations(container);
  });
});

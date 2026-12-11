import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../test-utils/a11y';
import { ImageAnnotationSurface } from './image-annotation-surface';

function renderSurface(
  props: Partial<React.ComponentProps<typeof ImageAnnotationSurface>> = {}
) {
  return render(
    <ImageAnnotationSurface
      ariaLabel='Annotate capture'
      aspectRatio='1280 / 720'
      testId='annotation-surface'
      {...props}
    >
      <img alt='Capture A' src='/capture.png' width={1280} height={720} />
    </ImageAnnotationSurface>
  );
}

describe('ImageAnnotationSurface', () => {
  it('renders a named native button whose box is the image box', () => {
    renderSurface();

    const surface = screen.getByRole('button', { name: 'Annotate capture' });
    expect(surface).toHaveAttribute('type', 'button');
    expect(surface).toHaveAttribute('data-slot', 'image-annotation-surface');
    expect(surface).toHaveStyle({ aspectRatio: '1280 / 720' });
    expect(surface.className).toContain('w-full');
    expect(surface.className).toContain('overflow-hidden');
    expect(surface.className).toContain('rounded-lg');
    // A button reset only: the frame adds no inner padding of its own.
    expect(surface.className).toContain('p-0');
    expect(surface.className).toContain('focus-visible:ring-2');
  });

  it('passes pointer and keyboard events straight through to the caller', () => {
    const onPointerDown = vi.fn();
    const onPointerUp = vi.fn();
    const onKeyDown = vi.fn();
    renderSurface({ onPointerDown, onPointerUp, onKeyDown });

    const surface = screen.getByTestId('annotation-surface');
    fireEvent.pointerDown(surface, { clientX: 20, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(surface, { clientX: 20, clientY: 10, pointerId: 1 });
    fireEvent.keyDown(surface, { key: 'ArrowRight' });

    expect(onPointerDown).toHaveBeenCalledOnce();
    expect(onPointerUp).toHaveBeenCalledOnce();
    expect(onKeyDown).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'ArrowRight' })
    );
  });

  it('reports focus entry and exit, and links its described-by text', async () => {
    const user = userEvent.setup();
    const onFocusChange = vi.fn();
    render(
      <>
        <p id='annotation-help'>Arrows move the cursor.</p>
        <ImageAnnotationSurface
          ariaLabel='Annotate capture'
          ariaDescribedBy='annotation-help'
          aspectRatio='16 / 9'
          testId='annotation-surface'
          onFocusChange={onFocusChange}
        >
          <img alt='' />
        </ImageAnnotationSurface>
      </>
    );

    const surface = screen.getByTestId('annotation-surface');
    expect(surface).toHaveAttribute('aria-describedby', 'annotation-help');

    await user.tab();
    expect(onFocusChange).toHaveBeenLastCalledWith(true);
    await user.tab();
    expect(onFocusChange).toHaveBeenLastCalledWith(false);
  });

  it('has no axe violations while interactive, disabled and in RTL', async () => {
    const interactive = renderSurface();
    await expectNoA11yViolations(interactive.container);
    interactive.unmount();

    const disabled = renderSurface({ disabled: true });
    await expectNoA11yViolations(disabled.container);
    disabled.unmount();

    const rtl = render(
      <div dir='rtl' lang='ar'>
        <ImageAnnotationSurface
          ariaLabel='علّق على اللقطة'
          aspectRatio='390 / 844'
          testId='annotation-surface'
        >
          <img alt='' />
        </ImageAnnotationSurface>
      </div>
    );
    await expectNoA11yViolations(rtl.container);
  });

  it('associates the disabled reason so it does not depend on hover', () => {
    renderSurface({
      disabled: true,
      disabledReason: 'This capture is read-only for your role.',
    });

    const surface = screen.getByRole('button', {
      name: 'Annotate capture',
      description: 'This capture is read-only for your role.',
    });
    expect(surface).toBeDisabled();

    const describedBy = surface.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)).toHaveTextContent(
      'This capture is read-only for your role.'
    );
  });

  it('drops out of the tab order and refuses activation when disabled', () => {
    const onClick = vi.fn();
    renderSurface({ disabled: true, onClick });

    const surface = screen.getByTestId('annotation-surface');
    expect(surface).toBeDisabled();

    fireEvent.click(surface);
    expect(onClick).not.toHaveBeenCalled();
  });
});

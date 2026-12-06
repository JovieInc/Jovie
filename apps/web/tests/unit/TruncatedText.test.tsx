import { TooltipProvider } from '@jovie/ui';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TruncatedText } from '@/components/atoms/TruncatedText';

const observe = vi.fn();
const disconnect = vi.fn();

class ResizeObserverMock {
  observe = observe;
  disconnect = disconnect;
}

describe('TruncatedText', () => {
  let originalResizeObserver: typeof ResizeObserver;

  beforeEach(() => {
    observe.mockClear();
    disconnect.mockClear();
    originalResizeObserver = global.ResizeObserver;
    global.ResizeObserver =
      ResizeObserverMock as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    global.ResizeObserver = originalResizeObserver;
  });

  describe('rendering', () => {
    it('renders text content', () => {
      render(<TruncatedText>Hello World</TruncatedText>);
      expect(screen.getByText('Hello World')).toBeInTheDocument();
    });

    it('applies custom className', () => {
      const { container } = render(
        <TruncatedText className='custom-class'>Text</TruncatedText>
      );
      const span = container.querySelector('span');

      expect(span).toHaveClass('custom-class');
    });

    it('forwards an optional title to the text span', () => {
      const { container } = render(
        <TruncatedText title='A, B and 3 more'>A, B and 3 more</TruncatedText>
      );
      const span = container.querySelector('span');

      // ds-cert:credit-format: truncated credit lines keep the full list
      // reachable via title.
      expect(span).toHaveAttribute('title', 'A, B and 3 more');
    });
  });

  describe('truncation lines', () => {
    it('applies single line truncation by default', () => {
      const { container } = render(<TruncatedText>Text</TruncatedText>);
      const span = container.querySelector('span');

      expect(span).toHaveClass('line-clamp-1');
    });

    it('applies single line truncation when lines=1', () => {
      const { container } = render(
        <TruncatedText lines={1}>Text</TruncatedText>
      );
      const span = container.querySelector('span');

      expect(span).toHaveClass('line-clamp-1');
      expect(span).not.toHaveClass('line-clamp-2');
    });

    it('applies two line truncation when lines=2', () => {
      const { container } = render(
        <TruncatedText lines={2}>Text</TruncatedText>
      );
      const span = container.querySelector('span');

      expect(span).toHaveClass('line-clamp-2');
      expect(span).not.toHaveClass('line-clamp-1');
    });
  });

  it('observes the text for resize and disconnects on unmount', () => {
    const { unmount } = render(<TruncatedText>Text</TruncatedText>);

    expect(observe).toHaveBeenCalledWith(screen.getByText('Text'));
    unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('shows the full text at the requested position even when it fits', async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <TruncatedText
          alwaysShowTooltip
          tooltipSide='bottom'
          tooltipAlign='end'
        >
          Complete title
        </TruncatedText>
      </TooltipProvider>
    );

    const trigger = screen.getByText('Complete title');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    fireEvent.focus(trigger);

    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Complete title'
    );
    expect(screen.getByTestId('tooltip-content')).toHaveAttribute(
      'data-side',
      'bottom'
    );
    expect(screen.getByTestId('tooltip-content')).toHaveAttribute(
      'data-align',
      'end'
    );
  });

  describe('memo behavior', () => {
    it('renders consistently across re-renders', () => {
      const { rerender } = render(<TruncatedText>Original</TruncatedText>);

      expect(screen.getByText('Original')).toBeInTheDocument();

      rerender(<TruncatedText>Original</TruncatedText>);
      expect(screen.getByText('Original')).toBeInTheDocument();
    });

    it('updates when text content changes', () => {
      const { rerender } = render(<TruncatedText>First</TruncatedText>);

      expect(screen.getByText('First')).toBeInTheDocument();

      rerender(<TruncatedText>Second</TruncatedText>);
      expect(screen.getByText('Second')).toBeInTheDocument();
      expect(screen.queryByText('First')).not.toBeInTheDocument();
    });

    it('updates when lines prop changes', () => {
      const { container, rerender } = render(
        <TruncatedText lines={1}>Text</TruncatedText>
      );

      expect(container.querySelector('span')).toHaveClass('line-clamp-1');

      rerender(<TruncatedText lines={2}>Text</TruncatedText>);
      expect(container.querySelector('span')).toHaveClass('line-clamp-2');
    });
  });

  describe('edge cases', () => {
    it('handles empty string', () => {
      render(<TruncatedText>{''}</TruncatedText>);

      const span = screen.getByText('', { selector: 'span' });
      expect(span).toBeInTheDocument();
    });

    it('handles very long text', () => {
      const longText = 'A'.repeat(500);
      render(<TruncatedText>{longText}</TruncatedText>);

      expect(screen.getByText(longText)).toBeInTheDocument();
    });

    it('handles special characters', () => {
      const specialText = '™ © ® — – test';
      render(<TruncatedText>{specialText}</TruncatedText>);

      expect(screen.getByText(specialText)).toBeInTheDocument();
    });
  });

  describe('className merging', () => {
    it('merges line-clamp with custom classes', () => {
      const { container } = render(
        <TruncatedText lines={1} className='text-sm font-bold'>
          Text
        </TruncatedText>
      );
      const span = container.querySelector('span');

      expect(span).toHaveClass('line-clamp-1');
      expect(span).toHaveClass('text-sm');
      expect(span).toHaveClass('font-bold');
    });

    it('handles conflicting truncation classes', () => {
      const { container } = render(
        <TruncatedText lines={1} className='line-clamp-3'>
          Text
        </TruncatedText>
      );
      const span = container.querySelector('span');

      // cn() merges classes - custom className may override default
      expect(span).toHaveClass('line-clamp-3');
    });
  });
});

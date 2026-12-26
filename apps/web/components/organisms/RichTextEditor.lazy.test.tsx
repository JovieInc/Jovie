import { act, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type {
  RichTextEditorHandle,
  RichTextEditorProps,
} from './RichTextEditor';
import { LazyRichTextEditor } from './RichTextEditor.lazy';

vi.mock('./RichTextEditor', async () => {
  const React = await import('react');
  return {
    RichTextEditor: React.forwardRef<
      { focus: () => void },
      { ariaLabel?: string }
    >(function StubEditor(_props, ref) {
      React.useImperativeHandle(ref, () => ({ focus: () => undefined }));
      return <div data-testid='editor' />;
    }),
  };
});

const props = {
  content: '',
  onChange: () => undefined,
} as unknown as RichTextEditorProps;

describe('LazyRichTextEditor', () => {
  it('holds the editor space until the code arrives, then hands over the ref', async () => {
    const ref = createRef<RichTextEditorHandle>();
    const { container } = render(
      <LazyRichTextEditor
        {...props}
        surface='page'
        minHeight='320px'
        ref={ref}
      />
    );

    expect(screen.queryByTestId('editor')).not.toBeInTheDocument();
    expect(container.querySelector('[aria-busy="true"]')).not.toHaveClass(
      'border'
    );
    expect(container.querySelector('[aria-busy="true"]')).toHaveStyle(
      'min-height: 320px'
    );
    await expectNoA11yViolations(container);

    expect(await screen.findByTestId('editor')).toBeInTheDocument();
    expect(ref.current).not.toBeNull();
  });

  it('opens in the same render once the editor was preloaded', async () => {
    // A fresh copy, so an editor loaded by another test cannot stand in for the preload.
    vi.resetModules();
    const fresh = await import('./RichTextEditor.lazy');
    await act(fresh.preloadRichTextEditor);

    render(<fresh.LazyRichTextEditor {...props} />);

    expect(screen.getByTestId('editor')).toBeInTheDocument();
  });
});

import { act, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { RichTextEditorHandle } from './RichTextEditor';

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

async function loadModule() {
  return import('./RichTextEditor.lazy');
}

type Props = Parameters<
  Awaited<ReturnType<typeof loadModule>>['LazyRichTextEditor']
>[0];
const props = { content: '', onChange: () => undefined } as unknown as Props;

describe('LazyRichTextEditor', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('holds the editor space until the code arrives, then hands over the ref', async () => {
    const { LazyRichTextEditor } = await loadModule();
    const ref = createRef<RichTextEditorHandle>();
    const { container } = render(
      <LazyRichTextEditor {...props} minHeight='320px' ref={ref} />
    );

    expect(screen.queryByTestId('editor')).not.toBeInTheDocument();
    expect(container.querySelector('[aria-busy="true"]')).toHaveStyle(
      'min-height: 320px'
    );
    await expectNoA11yViolations(container);

    expect(await screen.findByTestId('editor')).toBeInTheDocument();
    expect(ref.current).not.toBeNull();
  });

  it('opens in the same render once the editor was preloaded', async () => {
    const { LazyRichTextEditor, preloadRichTextEditor } = await loadModule();
    await act(preloadRichTextEditor);

    render(<LazyRichTextEditor {...props} />);

    expect(screen.getByTestId('editor')).toBeInTheDocument();
  });
});

'use client';

// @coverage-via apps/web/components/organisms/RichTextEditor.lazy.test.tsx
import { type ComponentType, lazy, type Ref, Suspense, useState } from 'react';
import type {
  RichTextEditorHandle,
  RichTextEditorProps,
} from './RichTextEditor';

type EditorProps = RichTextEditorProps & {
  readonly ref?: Ref<RichTextEditorHandle>;
};

let loadedEditor: ComponentType<EditorProps> | null = null;

async function loadEditor() {
  const { RichTextEditor } = await import('./RichTextEditor');
  loadedEditor = RichTextEditor;
  return { default: RichTextEditor as ComponentType<EditorProps> };
}

const LazyEditor = lazy(loadEditor);

/** Fetch the editor ahead of the first open. A failed fetch retries on open. */
export async function preloadRichTextEditor(): Promise<void> {
  if (loadedEditor) return;
  await loadEditor().catch(() => undefined);
}

/**
 * ProseMirror, tiptap and the Markdown parser are about 150 KB compressed.
 * Surfaces that open a document on demand use this so the editor never sits in
 * front of their first paint.
 */
export function LazyRichTextEditor(props: EditorProps) {
  // Pinned at mount: swapping component types later would drop the caret.
  const [Editor] = useState<ComponentType<EditorProps>>(
    () => loadedEditor ?? LazyEditor
  );

  return (
    <Suspense
      fallback={
        <div
          aria-busy='true'
          className={
            props.surface === 'page'
              ? undefined
              : 'rounded-lg border border-subtle bg-surface-1'
          }
          style={{ minHeight: props.minHeight ?? '16rem' }}
        />
      }
    >
      <Editor {...props} />
    </Suspense>
  );
}

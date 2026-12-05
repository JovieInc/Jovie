import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./DocumentVersionStrip', () => ({ DocumentVersionStrip: () => null }));

import { DocumentEditorHeader } from './DocumentEditorHeader';

describe('DocumentEditorHeader', () => {
  it('shows calm chrome: breadcrumb, version indicator, large title and a meta line', () => {
    render(
      <DocumentEditorHeader
        document={{ id: 'doc-1', currentRevision: 3 }}
        kind='script'
        title='Hook'
        metaText='12 words'
        onTitleChange={vi.fn()}
      />
    );
    expect(
      screen.getByRole('navigation', { name: 'Document Breadcrumb' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('document-version-indicator')).toHaveTextContent(
      'R3'
    );
    expect(screen.getByLabelText('Document Title')).toHaveValue('Hook');
    expect(screen.getByTestId('document-meta-line')).toHaveTextContent(
      '12 words'
    );
  });
});

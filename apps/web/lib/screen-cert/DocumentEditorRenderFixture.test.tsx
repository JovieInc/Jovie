import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { isAppRenderSurfaceId } from './app-render-surfaces';
import { DocumentEditorRenderFixture } from './DocumentEditorRenderFixture';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

describe('document editor render fixture', () => {
  it('is a registered app render surface', () => {
    expect(isAppRenderSurfaceId('document-editor')).toBe(true);
  });

  it('opens the script in the real editor with its revision history and no request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<DocumentEditorRenderFixture />);
    const panel = await screen.findByTestId('document-editor-render-panel');
    expect(
      await within(panel).findByRole('textbox', { name: 'Document Title' })
    ).toHaveValue('Deep End launch film');
    expect(within(panel).getByTestId('document-meta-line')).toHaveTextContent(
      '2 scenes'
    );
    const strip = within(panel).getByTestId('document-version-strip');
    expect(within(strip).getAllByRole('listitem')).toHaveLength(3);
    expect(within(strip).getByText('R3')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

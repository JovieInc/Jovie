import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { isAppRenderSurfaceId } from './app-render-surfaces';
import { LibraryDocumentMentionsRenderFixture } from './LibraryDocumentMentionsRenderFixture';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

describe('Library document visual fixture', () => {
  it('renders the current release title and DSP logo in the actual editor', async () => {
    expect(isAppRenderSurfaceId('library-document-mentions')).toBe(true);
    render(<LibraryDocumentMentionsRenderFixture />);
    const editor = await screen.findByLabelText('Document Content');
    expect(editor).toHaveTextContent(
      'Pitch Night Drive to Spotify before Friday.'
    );
    const dsp = screen.getByRole('button', { name: 'Spotify' });
    expect(dsp.querySelector('[data-dsp-icon="spotify"]')).toBeInTheDocument();
  });
});

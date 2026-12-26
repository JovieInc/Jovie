import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConnectedReleaseEmptyState } from './ReleaseProviderMatrixNotices';

describe('ConnectedReleaseEmptyState', () => {
  it('fans three fallback covers above the import action', () => {
    const { container } = render(
      <ConnectedReleaseEmptyState
        visible
        canCreateManualReleases
        isSyncing={false}
        onSync={vi.fn()}
        onCreateManual={vi.fn()}
      />
    );

    expect(screen.getByText('Bring in your releases')).toBeInTheDocument();
    expect(container.querySelectorAll('[data-artwork-fallback]')).toHaveLength(
      3
    );
  });

  it('renders nothing when not visible', () => {
    const { container } = render(
      <ConnectedReleaseEmptyState
        visible={false}
        canCreateManualReleases
        isSyncing={false}
        onSync={vi.fn()}
        onCreateManual={vi.fn()}
      />
    );

    expect(container).toBeEmptyDOMElement();
  });
});

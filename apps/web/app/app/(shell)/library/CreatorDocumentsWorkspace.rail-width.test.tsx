import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { RAIL_WIDTH_WIDE } from '@/components/molecules/drawer/entityRailConfig';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';
import { CreatorDocumentsWorkspace } from './CreatorDocumentsWorkspace';
import { document } from './creator-document-test-fixture';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock('@/components/molecules/drawer/entityRailConfig', () => ({
  RAIL_WIDTH_WIDE: 496,
}));

vi.mock('@/components/organisms/RichTextEditor', () => ({
  RichTextEditor: () => null,
}));

function RegisteredDocumentRail() {
  return useRightPanel();
}

it('uses the shared wide rail footprint when opening a private document', async () => {
  render(
    <RightPanelProvider>
      <CreatorDocumentsWorkspace
        creatorProfileId='synthetic-owner'
        initialDocuments={[document]}
      />
      <RegisteredDocumentRail />
    </RightPanelProvider>
  );
  fireEvent.click(screen.getByRole('button', { name: /A durable idea/ }));

  expect(
    await screen.findByRole('complementary', {
      name: 'Private creator document',
    })
  ).toHaveStyle({ width: `${RAIL_WIDTH_WIDE}px` });
});

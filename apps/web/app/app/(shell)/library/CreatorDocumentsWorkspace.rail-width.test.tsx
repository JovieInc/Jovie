import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CreatorDocumentsWorkspace } from './CreatorDocumentsWorkspace';
import { document } from './creator-document-test-fixture';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock('@/components/organisms/RichTextEditor', () => ({
  RichTextEditor: () => null,
}));

it('keeps selection, editor and properties in distinct accessible regions', () => {
  render(
    <CreatorDocumentsWorkspace
      creatorProfileId='synthetic-owner'
      initialDocuments={[document]}
    />
  );
  const list = screen.getByRole('complementary', { name: 'Documents List' });
  const row = within(list).getByRole('button', { name: /A durable idea/ });
  fireEvent.click(row);
  expect(row).toHaveAttribute('aria-pressed', 'true');
  const editor = screen.getByRole('region', {
    name: 'Private Creator Document',
  });
  const properties = within(editor).getByRole('complementary', {
    name: 'Document Properties',
  });
  expect(within(editor).getByLabelText('Document Title')).toHaveValue(
    document.title
  );
  expect(within(properties).getByLabelText('Document Type')).toBeVisible();
  fireEvent.click(
    within(editor).getByRole('button', { name: 'Back To Documents' })
  );
  expect(
    screen.queryByRole('region', { name: 'Private Creator Document' })
  ).toBeNull();
  expect(row).toHaveAttribute('aria-pressed', 'false');
});

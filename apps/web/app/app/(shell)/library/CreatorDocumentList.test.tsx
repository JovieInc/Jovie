import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CreatorDocumentList } from './CreatorDocumentList';
import { document } from './creator-document-test-fixture';

it('pins Voice and brand above other documents and selects it by id', () => {
  const onSelect = vi.fn();
  const voice = {
    ...document,
    id: '20000000-0000-4000-8000-000000000002',
    title: 'Voice and brand',
    isVoiceAndBrand: true as const,
  };
  render(
    <CreatorDocumentList
      documents={[document, voice]}
      loadFailed={false}
      onSelect={onSelect}
    />
  );

  const pinned = screen.getByRole('button', {
    name: 'Voice and brand, pinned',
  });
  expect(screen.getAllByRole('button')[0]).toBe(pinned);
  fireEvent.click(pinned);
  expect(onSelect).toHaveBeenCalledWith(voice.id);
});

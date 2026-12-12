import { ensureVoiceAndBrandDocument, listCreatorDocuments } from './store';

const VOICE_AND_BRAND_TITLE = 'Voice and brand';
const VOICE_AND_BRAND_OUTLINE = [
  'How I sound',
  'Words I use and avoid',
  'What I never post',
  'Look and colour notes',
].join('\n\n');

export async function loadFirstLibraryDocumentPage(
  profileId: string,
  userId: string
) {
  const [page, voiceAndBrand] = await Promise.all([
    listCreatorDocuments(profileId),
    listCreatorDocuments(profileId, { voiceAndBrand: true }),
  ]);
  if (voiceAndBrand.documents.length > 0) {
    return {
      ...page,
      documents: [...voiceAndBrand.documents, ...page.documents],
    };
  }

  await ensureVoiceAndBrandDocument(
    profileId,
    userId,
    VOICE_AND_BRAND_TITLE,
    VOICE_AND_BRAND_OUTLINE
  );
  const pinned = await listCreatorDocuments(profileId, { voiceAndBrand: true });
  return { ...page, documents: [...pinned.documents, ...page.documents] };
}

export async function loadLibraryDocuments(
  profileId: string,
  requestedId: string | null,
  userId: string
) {
  const page = await loadFirstLibraryDocumentPage(profileId, userId);
  if (
    !requestedId ||
    !page.nextCursor ||
    page.documents.some(item => item.id === requestedId)
  ) {
    return page;
  }

  const selected = await listCreatorDocuments(profileId, {
    documentId: requestedId,
  });
  return { ...page, documents: [...page.documents, ...selected.documents] };
}

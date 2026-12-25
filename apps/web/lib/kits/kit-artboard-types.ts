import type { KitBoardRevision } from '@/lib/artboards/kit-board';
import type { KitElementType, KitImportPurpose } from './import-purpose';

/** Client-safe shapes for the kit artboard view (JOV-17677). */

export type KitArtboardView = Readonly<{
  artboardId: string;
  kitId: string;
  head: KitBoardRevision;
  revisions: readonly {
    revision: number;
    operationType: string | null;
    restoredFrom: number | null;
    createdAt: string;
  }[];
}>;

export type KitCollectionElement = Readonly<{
  id: string;
  name: string;
  elementType: KitElementType;
  importPurpose: KitImportPurpose;
  purposeSource: 'auto' | 'person';
  pinnedVersionId: string;
  version: number;
  coverUrl: string | null;
}>;

export type KitCollection = Readonly<{
  kit: { id: string; name: string };
  elements: readonly KitCollectionElement[];
  keptShots: readonly {
    id: string;
    assetVersionId: string;
    url: string;
    keptAt: string;
  }[];
}>;

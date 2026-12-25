'use client';

import '@/styles/system-b-app.css';
import { KitArtboard } from '@/app/app/(shell)/library/kit-artboard/KitArtboard';
import {
  KIT_ARTBOARD_FIXTURE_BOARD,
  KIT_ARTBOARD_FIXTURE_COLLECTION,
} from '@/app/app/(shell)/library/kit-artboard/kit-artboard-fixture';

/** The kit artboard in Work (JOV-17677) on the story's fixture state. */
export function KitArtboardRenderFixture() {
  return (
    <KitArtboard
      initialBoard={KIT_ARTBOARD_FIXTURE_BOARD}
      collection={KIT_ARTBOARD_FIXTURE_COLLECTION}
    />
  );
}

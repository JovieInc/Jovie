import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import {
  isRenderFixtureEnabled,
  RENDER_FIXTURE_METADATA,
} from '@/lib/render-fixture-policy';
import { AlbumArtRenderFixture } from '@/lib/screen-cert/AlbumArtRenderFixture';

export const metadata = RENDER_FIXTURE_METADATA;

export default async function AlbumArtRenderPage() {
  await connection();
  if (!isRenderFixtureEnabled()) notFound();

  return <AlbumArtRenderFixture />;
}

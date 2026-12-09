const unlocked = 'public-routes-librarysharedrop--web-171-unlocked-drop';
const missing = 'public-routes-librarylaunchnotfound--missing-link';
const locked = 'library-librarysharepassphrasegate--locked';

const stories = new Map([
  [
    'apps/web/app/api/library/share-drops/route.ts',
    'library-librarysharedropcreator--link-ready',
  ],
  ['apps/web/app/drop/[token]/not-found.tsx', missing],
  ['apps/web/app/drop/[token]/page.tsx', unlocked],
  ['apps/web/app/drop/[token]/route.ts', unlocked],
  ['apps/web/app/launch/[token]/not-found.tsx', missing],
  ['apps/web/app/launch/[token]/page.tsx', unlocked],
  [
    'apps/web/components/features/library-share/LibraryLaunchNotFound.stories.tsx',
    missing,
  ],
  [
    'apps/web/components/features/library-share/LibraryShareDropSurface.stories.tsx',
    unlocked,
  ],
  [
    'apps/web/components/features/library-share/LibrarySharePassphraseGate.tsx',
    locked,
  ],
  ['apps/web/lib/library-share/constants.ts', unlocked],
  ['apps/web/lib/library-share/token.ts', unlocked],
]);

export function libraryLaunchStoryCaptureRoute(file) {
  const id = stories.get(file);
  return id ? `/iframe.html?id=${id}&viewMode=story` : undefined;
}

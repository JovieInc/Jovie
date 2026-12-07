import {
  discoverVersionedManifests,
  planStamp,
} from '../../../version-stamp.mjs';

export const releaseStampManifests = discoverVersionedManifests();
export const deterministicReleaseStampFiles = [
  'CHANGELOG.md',
  'VERSION',
  'version.json',
  ...releaseStampManifests,
];
const releaseStampBaseVersion = '26.8.1';
export const releaseStampNextVersion = '26.8.2';
const releaseStampDateISO = '2026-08-31';

function releaseManifest(path, version = releaseStampBaseVersion) {
  return `${JSON.stringify(
    {
      name: path === 'package.json' ? 'jovie-monorepo' : path.split('/')[1],
      version,
      private: true,
      scripts: { test: 'node --test' },
    },
    null,
    2
  )}\n`;
}

export function releaseStampContents(headOverrides = {}) {
  const base = {
    'CHANGELOG.md':
      '# Changelog\n\n## [Unreleased]\n\n### Fixed\n- Guard repair.\n\n## [26.8.1] - 2026-08-30\n',
    VERSION: `${releaseStampBaseVersion}\n`,
    'version.json': `${JSON.stringify(
      { version: releaseStampBaseVersion },
      null,
      2
    )}\n`,
  };
  for (const manifest of releaseStampManifests) {
    base[manifest] = releaseManifest(manifest);
  }

  const head = { ...base };
  for (const write of planStamp({
    currentVersion: releaseStampBaseVersion,
    nextVersion: releaseStampNextVersion,
    manifests: releaseStampManifests.map(path => ({
      content: base[path],
      path,
    })),
    versionFile: base.VERSION,
    changelog: base['CHANGELOG.md'],
    dateISO: releaseStampDateISO,
  })) {
    head[write.path] = write.content;
  }

  return {
    getBaseContent: path => base[path],
    getHeadContent: path => ({ ...head, ...headOverrides })[path],
  };
}

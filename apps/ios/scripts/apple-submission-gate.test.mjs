import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  announcedSdkMajor,
  checkArchive,
  checkRequiredReasons,
  checkUsageDescriptions,
  checkWorkflowRunners,
  loadPolicy,
  partition,
  runSource,
  sdkMajor,
  stripSwiftComments,
  xcodeMajor,
} from './apple-submission-gate.mjs';

const policy = loadPolicy();

test('reads SDK and Xcode majors the way Apple stamps them', () => {
  assert.equal(sdkMajor('iphoneos26.5'), 26);
  assert.equal(sdkMajor('iphoneos27.0'), 27);
  assert.equal(sdkMajor('27.1'), 27);
  assert.equal(sdkMajor(undefined), null);
  assert.equal(xcodeMajor('2650'), 26);
  assert.equal(xcodeMajor('2700'), 27);
  assert.equal(xcodeMajor('1640'), 16);
  assert.equal(xcodeMajor('beta'), null);
});

test('the SDK floor is the highest requirement Apple has announced', () => {
  assert.equal(
    announcedSdkMajor({
      rows: [
        { minSdkMajor: 26 },
        { minSdkMajor: 27, effectiveDate: '2099-01-01' },
      ],
    }),
    27
  );
  assert.throws(() => announcedSdkMajor({ rows: [] }));
  const table = JSON.parse(
    readFileSync(
      new URL('../config/app-store-min-sdk.json', import.meta.url),
      'utf8'
    )
  );
  assert.equal(policy.minimumSdkMajor, announcedSdkMajor(table));
  assert.ok(policy.minimumSdkMajor >= 27);
  assert.equal(policy.minimumXcodeMajor, policy.minimumSdkMajor);
  assert.ok(
    policy.appleFindings.some(finding => finding.code === 'ITMS-90725')
  );
});

test('flags any iOS job still on an older macOS image', () => {
  const files = {
    'a.yml':
      'jobs:\n  build:\n    runs-on: macos-26\n  route:\n    runs-on: ubuntu-latest\n',
    'b.yml':
      'jobs:\n  build:\n    runs-on: ${{ inputs.mac-child && fromJSON(\'["self-hosted","jovie-mac"]\') || \'xcode-27\' }}\n',
  };
  const local = { ...policy, iosWorkflows: ['a.yml', 'b.yml', 'missing.yml'] };
  const found = checkWorkflowRunners(local, file => files[file] ?? null);
  assert.deepEqual(
    found.map(v => v.id),
    ['runner:a.yml:macos-26', 'workflow-missing:missing.yml']
  );
});

test('a newly announced SDK fails the gate until the runner moves', () => {
  const next = {
    ...policy,
    iosWorkflows: [],
    minimumSdkMajor: 28,
    minimumXcodeMajor: 28,
  };
  assert.deepEqual(
    checkWorkflowRunners(next, () => '').map(v => v.id),
    [`policy-runner:${policy.hostedRunnerLabel}`]
  );
});

test('a required-reason API needs a declared reason in the privacy manifest', () => {
  const sources = [
    {
      file: 'Disk.swift',
      text: 'let x = try url.resourceValues(forKeys: [.volumeAvailableCapacityKey])',
    },
  ];
  const undeclared = checkRequiredReasons(policy, { sources, manifest: {} });
  assert.deepEqual(
    undeclared.map(v => v.id),
    ['privacy-reason:NSPrivacyAccessedAPICategoryDiskSpace']
  );
  const declared = checkRequiredReasons(policy, {
    sources,
    manifest: {
      NSPrivacyAccessedAPITypes: [
        {
          NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace',
          NSPrivacyAccessedAPITypeReasons: ['E174.1'],
        },
      ],
    },
  });
  assert.deepEqual(declared, []);
});

test('a mention inside a comment is not a call', () => {
  const text = stripSwiftComments(
    '// systemUptime is not used\n/* volumeAvailableCapacityKey */\nlet a = 1'
  );
  assert.ok(!text.includes('systemUptime'));
  assert.ok(!text.includes('volumeAvailableCapacityKey'));
});

test('a permission-gated API needs real usage text', () => {
  const sources = [
    {
      file: 'Photos.swift',
      text: 'PHPhotoLibrary.requestAuthorization(for: .readWrite) { _ in }',
    },
  ];
  assert.deepEqual(
    checkUsageDescriptions(policy, {
      sources,
      infoPlist: { NSPhotoLibraryUsageDescription: 'x' },
    }).map(v => v.id),
    ['usage-description:NSPhotoLibraryUsageDescription']
  );
  assert.deepEqual(
    checkUsageDescriptions(policy, {
      sources,
      infoPlist: {
        NSPhotoLibraryUsageDescription:
          'Jovie picks photos worth sharing from your library.',
      },
    }),
    []
  );
});

test('refuses an archive built with the iOS 26.5 SDK, like builds 7179 to 8763', () => {
  const found = checkArchive(policy, {
    info: { DTSDKName: 'iphoneos26.5', DTXcode: '2650' },
    hasPrivacyManifest: false,
  });
  assert.deepEqual(
    found.map(v => v.id),
    ['archive-sdk', 'archive-xcode', 'archive-privacy-manifest']
  );
  assert.match(found[0].message, /ITMS-90725/);
});

test('passes an archive built with Xcode 27 and the iOS 27 SDK', () => {
  assert.deepEqual(
    checkArchive(policy, {
      info: { DTSDKName: 'iphoneos27.0', DTXcode: '2700' },
      hasPrivacyManifest: true,
    }),
    []
  );
});

test('baselined ids warn and new ids block', () => {
  const { blocking, baselined } = partition(
    [
      { id: 'old', message: '' },
      { id: 'new', message: '' },
    ],
    new Set(['old'])
  );
  assert.deepEqual(
    blocking.map(v => v.id),
    ['new']
  );
  assert.deepEqual(
    baselined.map(v => v.id),
    ['old']
  );
});

test('the repo passes the source gate', () => {
  assert.deepEqual(runSource(), []);
});

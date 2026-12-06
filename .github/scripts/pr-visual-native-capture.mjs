import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { nativeVisualSurfaces } from './pr-visual-native-surfaces.mjs';

const {
  HEAD_SHA: sourceSha,
  PR_VISUAL_NATIVE_SCREENS,
  RUNNER_TEMP,
} = process.env;
const screens = JSON.parse(PR_VISUAL_NATIVE_SCREENS);
const actualSha = execFileSync('git', ['rev-parse', 'HEAD'], {
  encoding: 'utf8',
}).trim();
if (!/^[0-9a-f]{40}$/.test(sourceSha) || actualSha !== sourceSha) {
  throw new Error('iOS capture requires the exact PR head checkout');
}
if (
  !Array.isArray(screens) ||
  !screens.length ||
  !screens.every(screen => Object.hasOwn(nativeVisualSurfaces, screen))
) {
  throw new Error('iOS capture requires known screen IDs');
}

const run = (command, args, env = process.env) =>
  execFileSync(command, args, { env, stdio: 'inherit' });
const xcode = 'apps/ios/scripts/run-xcodebuild.sh';
const destination = execFileSync('bash', [xcode, 'destination'], {
  encoding: 'utf8',
}).trim();
const simulator = destination.match(
  /^platform=iOS Simulator,id=([a-f0-9-]{36})$/i
)?.[1];
if (!simulator)
  throw new Error(`Expected an iOS simulator, got ${destination}`);
const devices = JSON.parse(
  execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'])
);
const device = Object.values(devices.devices)
  .flat()
  .find(candidate => candidate.udid === simulator);
if (!device?.name.startsWith('iPhone'))
  throw new Error('iOS evidence requires an iPhone simulator');

run('xcrun', ['simctl', 'bootstatus', simulator, '-b']);
run('xcrun', ['simctl', 'ui', simulator, 'appearance', 'dark']);
const work = join(RUNNER_TEMP, 'pr-visual-ios');
const bundle = join(work, 'visual.xcresult');
const exportsDir = join(work, 'attachments');
const output = process.env.PR_VISUAL_OUT;
mkdirSync(work, { recursive: true });
mkdirSync(output, { recursive: true });

const shellPaneTest = 'JovieUITests/testEveryRootOpensBothPanesFromMidScreen';
const captureShellPanes =
  screens.includes('ios-shell') || screens.includes('ios-library');
const tests = screens.map(screen => nativeVisualSurfaces[screen].test);
if (captureShellPanes) {
  tests.push(
    shellPaneTest,
    'JovieUITests/testLibraryAssetTapOpensDedicatedItemScreen'
  );
}

run(
  'xcodebuild',
  [
    'test',
    '-project',
    'apps/ios/Jovie.xcodeproj',
    '-scheme',
    'Jovie',
    '-destination',
    destination,
    '-derivedDataPath',
    join(work, 'build'),
    '-resultBundlePath',
    bundle,
    '-parallel-testing-enabled',
    'NO',
    ...tests.map(test => `-only-testing:JovieUITests/${test}`),
    'CODE_SIGNING_ALLOWED=NO',
  ],
  { ...process.env, TEST_RUNNER_JOVIE_IOS_PR_VISUAL: '1' }
);
run('xcrun', [
  'xcresulttool',
  'export',
  'attachments',
  '--path',
  bundle,
  '--output-path',
  exportsDir,
]);

const attachments = JSON.parse(
  readFileSync(join(exportsDir, 'manifest.json'), 'utf8')
);
function copyScreenshot(test, attachment, screenshot) {
  const matching = attachments
    .filter(group => group.testIdentifier === `${test}()`)
    .flatMap(group => group.attachments)
    .filter(entry =>
      entry.suggestedHumanReadableName?.startsWith(`iOS ${attachment}_`)
    );
  const file = matching[0]?.exportedFileName;
  if (
    matching.length !== 1 ||
    !file ||
    basename(file) !== file ||
    !file.endsWith('.png')
  ) {
    throw new Error(`Missing unique screenshot attachment for ${screenshot}`);
  }
  copyFileSync(join(exportsDir, file), join(output, screenshot));
}

const nativeCaptures = screens.map(screen => {
  const { test, attachment } = nativeVisualSurfaces[screen];
  const screenshot = `${screen}.png`;
  copyScreenshot(test, attachment, screenshot);
  return { screen, device: device.name, appearance: 'dark', screenshot };
});
if (captureShellPanes) {
  for (const root of [
    'home',
    'work',
    'identity',
    'audience',
    'inbox',
    'calendar',
  ]) {
    for (const pane of ['main', 'sidebar', 'rail']) {
      const attachment = `shell-${root}-${pane}`;
      copyScreenshot(shellPaneTest, attachment, `${attachment}.png`);
    }
  }
}
writeFileSync(
  join(output, 'manifest.json'),
  JSON.stringify({ sourceSha, nativeCaptures }, null, 2)
);

import { execFileSync, spawn } from 'node:child_process';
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
  throw new Error('Native capture requires the exact PR head checkout');
}
if (
  !Array.isArray(screens) ||
  !screens.length ||
  !screens.every(screen => Object.hasOwn(nativeVisualSurfaces, screen))
) {
  throw new Error('Native capture requires known screen IDs');
}

const run = (command, args, env = process.env) =>
  execFileSync(command, args, { env, stdio: 'inherit' });
// The build and the simulator's first boot each take minutes and need nothing
// from each other, so they run side by side.
const start = (command, args, env = process.env) =>
  new Promise((resolve, reject) => {
    spawn(command, args, { env, stdio: 'inherit' })
      .on('error', reject)
      .on('exit', code =>
        code === 0
          ? resolve()
          : reject(new Error(`${command} ${args[0]} exited with ${code}`))
      );
  });
const output = process.env.PR_VISUAL_OUT;
mkdirSync(output, { recursive: true });

function iosDestination() {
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

  return { destination, device: device.name, simulator };
}

async function capturePlatform(platform, requested, beside) {
  const isMac = platform === 'macos';
  const target = isMac ? 'JovieMac' : 'Jovie';
  const testTarget = isMac ? 'JovieMacTests' : 'JovieUITests';
  const { destination, device, simulator } = isMac
    ? {
        destination: `platform=macOS,arch=${process.arch === 'arm64' ? 'arm64' : 'x86_64'}`,
        device: 'Mac',
      }
    : iosDestination();

  const work = join(RUNNER_TEMP, `pr-visual-${platform}`);
  const bundle = join(work, 'visual.xcresult');
  const exportsDir = join(work, 'attachments');
  mkdirSync(work, { recursive: true });

  const settings = [
    'CODE_SIGNING_ALLOWED=NO',
    'COMPILER_INDEX_STORE_ENABLE=NO',
  ];
  const xcodebuild = (action, args, on = destination) => [
    action,
    '-project',
    `apps/ios/${target}.xcodeproj`,
    '-scheme',
    // The pictures need only the UI tests, so the unit tests aren't compiled.
    isMac ? target : testTarget,
    '-destination',
    on,
    '-derivedDataPath',
    join(work, 'build'),
    ...args,
    ...settings,
  ];
  await Promise.all([
    start(
      'xcodebuild',
      // Naming the simulator here would hold the build until it has booted.
      isMac
        ? xcodebuild('build-for-testing', [])
        : xcodebuild(
            'build-for-testing',
            [`ARCHS=${process.arch === 'arm64' ? 'arm64' : 'x86_64'}`],
            'generic/platform=iOS Simulator'
          )
    ),
    simulator && start('xcrun', ['simctl', 'bootstatus', simulator, '-b']),
    // The tests get the machine to themselves.
    beside,
  ]);
  if (simulator)
    run('xcrun', ['simctl', 'ui', simulator, 'appearance', 'dark']);
  run(
    'xcodebuild',
    xcodebuild('test-without-building', [
      '-resultBundlePath',
      bundle,
      '-parallel-testing-enabled',
      'NO',
      ...new Set(
        requested.map(
          screen =>
            `-only-testing:${testTarget}/${nativeVisualSurfaces[screen].test}`
        )
      ),
    ]),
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
  return requested.map(screen => {
    const { test, attachment } = nativeVisualSurfaces[screen];
    const prefix = isMac ? attachment : `iOS ${attachment}`;
    const matching = attachments
      .filter(group => group.testIdentifier === `${test}()`)
      .flatMap(group => group.attachments)
      .filter(entry =>
        entry.suggestedHumanReadableName?.startsWith(`${prefix}_`)
      );
    const file = matching[0]?.exportedFileName;
    if (
      matching.length !== 1 ||
      !file ||
      basename(file) !== file ||
      !file.endsWith('.png')
    ) {
      throw new Error(`Missing unique screenshot attachment for ${screen}`);
    }
    const screenshot = `${screen}.png`;
    copyFileSync(join(exportsDir, file), join(output, screenshot));
    return { screen, device, appearance: 'dark', screenshot };
  });
}

const capture = async (platform, beside) => {
  const requested = screens.filter(
    screen => (nativeVisualSurfaces[screen].platform ?? 'ios') === platform
  );
  return requested.length ? capturePlatform(platform, requested, beside) : [];
};
// The Mac app builds and is pictured while the iPhone app builds.
const mac = capture('macos');
const nativeCaptures = [...(await capture('ios', mac)), ...(await mac)];
writeFileSync(
  join(output, 'manifest.json'),
  JSON.stringify({ sourceSha, nativeCaptures }, null, 2)
);

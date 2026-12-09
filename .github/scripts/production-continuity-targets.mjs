export const DEFAULT_TARGETS = Object.freeze([
  {
    id: 'jovie-production',
    url: 'https://jov.ie/api/health/build-info',
  },
  {
    id: 'summer-production',
    url: 'https://summer.jov.ie/runtime/v1/health',
  },
]);

export function parseTargets(values, defaultTargets = DEFAULT_TARGETS) {
  if (values.length === 0) return defaultTargets;
  return values.map(value => {
    const separator = value.indexOf('=');
    if (separator <= 0)
      throw new Error('--target must be formatted id=https://url');
    const id = value.slice(0, separator);
    const url = value.slice(separator + 1);
    if (!URL.canParse(url) || new URL(url).protocol !== 'https:') {
      throw new Error('continuity targets must use HTTPS');
    }
    return { id, url };
  });
}

export function parseCliArgs(argv) {
  const args = { targets: [], output: null, githubOutput: null };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === '--target' && value) {
      args.targets.push(value);
      index += 1;
    } else if (flag === '--output' && value) {
      args.output = value;
      index += 1;
    } else if (flag === '--github-output' && value) {
      args.githubOutput = value;
      index += 1;
    } else {
      throw new Error(`unsupported production continuity argument: ${flag}`);
    }
  }
  return args;
}

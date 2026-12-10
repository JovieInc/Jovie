// CLI plumbing for assert-live-production-bind.mjs: flags and the recorded
// live/main observation fixtures.
// Split from assert-live-production-bind.mjs to stay under the size-500 guard.
import { readFileSync } from 'node:fs';

import { exactSha } from './assert-live-production-bind-constants.mjs';
import { PRODUCTION_BUILD_INFO_URL } from './assert-live-production-bind-observation.mjs';

export function parseArgs(argv) {
  const args = {
    fixture: null,
    liveSha: null,
    mainSha: process.env.MAIN_SHA ?? '',
    url: process.env.PRODUCTION_BUILD_INFO_URL || PRODUCTION_BUILD_INFO_URL,
    allowInFlightSupersede: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === '--fixture' && value) {
      args.fixture = value;
      index += 1;
    } else if (flag === '--main-sha' && value) {
      args.mainSha = value;
      index += 1;
    } else if (flag === '--live-sha' && value) {
      args.liveSha = value;
      index += 1;
    } else if (flag === '--build-info-url' && value) {
      args.url = value;
      index += 1;
    } else if (flag === '--allow-in-flight-supersede') {
      args.allowInFlightSupersede = true;
    }
  }

  return args;
}

export function loadFixture(path) {
  const fixture = JSON.parse(readFileSync(path, 'utf8'));
  return {
    liveSha: exactSha(fixture?.live?.commitSha) ?? exactSha(fixture?.liveSha),
    mainSha: exactSha(fixture?.mainSha) ?? exactSha(fixture?.originMainSha),
  };
}

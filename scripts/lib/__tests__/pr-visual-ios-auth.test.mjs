import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('native iOS auth callers route to an existing signed-out iPhone assertion', () => {
  const result = routeChangedFiles([
    'apps/ios/Jovie/App/MobileAuthReturn.swift',
    'apps/ios/Jovie/App/MobileBrowserAuthURLBuilder.swift',
    'apps/ios/Jovie/Core/AuthTokenExchange.swift',
    'apps/ios/Jovie/Core/NativeSessionRevoker.swift',
    'apps/ios/Jovie/Features/Auth/MobileAuthCoordinator.swift',
  ]);
  assert.deepEqual(result.nativeScreens, ['ios-auth']);
  assert.deepEqual(result.routes, []);
  assert.equal(result.missingCoverage, undefined);
});

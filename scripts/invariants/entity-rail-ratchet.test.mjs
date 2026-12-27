import assert from 'node:assert/strict';
import test from 'node:test';
import { compare, scan } from './entity-rail-ratchet.mjs';

test('legacy shell imports count files, custom sections and registrations count occurrences', () => {
  const file = 'apps/web/New.tsx';
  const source = `import {RightDrawer as Rail, DrawerTabs, useRegisterRightPanel as register} from 'ui';
 register(<Rail/>);register(<EntityRail/>);const v=<Other/>;register(v);
 const sections=[{kind:'custom'},{kind:"custom"}];`;
  const found = scan([file], () => source);
  assert.deepEqual(found, {
    ['shell:' + file]: 1,
    ['custom:' + file]: 2,
    ['panel:' + file]: 2,
  });
  assert.equal(compare(found, {}).length, 3);
  assert.match(compare(found, {})[0], /defineEntityRail.*entity-rail.md/);
  assert.deepEqual(compare({}, found), []);
});
test('optional fields ratchet separately for each kind and slot', () => {
  const result = scan(
    ['apps/web/components/molecules/drawer/entityRailDefinition.ts'],
    () => `import {RightDrawer} from './RightDrawer';
 type RailSection={kind:'text';a?:string}|{kind:'rows';b?:number};interface RailIdentity{pic?:string}`
  );
  assert.deepEqual(result, {
    'optional:RailSection:text': 1,
    'optional:RailSection:rows': 1,
    'optional:RailIdentity:base': 1,
  });
});

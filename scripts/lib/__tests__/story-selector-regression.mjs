import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { SCRIPT_CONTRACT_VITEST_TESTS } from '../../ci-fast-lanes.mjs';
import {
  parseStoryRegistrationMappings,
  selectScriptContracts,
  storyRegistrationPaths,
} from '../script-contract-affected.mjs';

const ROOT = 'apps/web/components/features/';
const REGISTRATION_TEST =
  'scripts/lib/__tests__/pr-visual-story-capture-registration.test.mjs';
const REGISTRATION_GROUP = SCRIPT_CONTRACT_VITEST_TESTS.find(entry =>
  entry.split(' ').includes(REGISTRATION_TEST)
);
const MAPPED_STORY = `${ROOT}selector-fixtures/views/MappedView.states.stories.tsx`;
const UNMAPPED_STORY = `${ROOT}selector-fixtures/views/UnmappedView.states.stories.tsx`;
const MAPPED_DATA =
  "export const certConsumerStories = [['selector-fixtures/views/MappedView.tsx', 'mapped-view']];";
const OTHER_DATA =
  "export const certConsumerStories = [['selector-fixtures/views/OtherView.tsx', 'other-view']];";

export function verify() {
  assert.ok(REGISTRATION_GROUP);
  assert.deepEqual(
    storyRegistrationPaths(MAPPED_DATA),
    new Set([MAPPED_STORY])
  );
  assert.deepEqual(parseStoryRegistrationMappings(MAPPED_DATA), [
    ['selector-fixtures/views/MappedView.tsx', 'mapped-view'],
  ]);

  const root = mkdtempSync(join(tmpdir(), 'story-selector-regression-'));
  const catalog = [REGISTRATION_GROUP];
  const write = (file, source = '') => {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source);
  };
  for (const file of REGISTRATION_GROUP.split(' ')) write(file);
  const options = { root, node: [], vitest: catalog };
  try {
    const mapped = selectScriptContracts([MAPPED_STORY], {
      ...options,
      trustedStorySource: MAPPED_DATA,
    });
    assert.deepEqual(mapped, {
      full: false,
      node: [],
      vitest: [REGISTRATION_GROUP],
    });

    const unmapped = selectScriptContracts([UNMAPPED_STORY], {
      ...options,
      trustedStorySource: OTHER_DATA,
    });
    assert.deepEqual(unmapped, { full: false, node: [], vitest: [] });

    const preselectedPath =
      'scripts/lib/__tests__/preselected-selector.test.mjs';
    const preselectedGroup = preselectedPath;
    write(preselectedPath);
    const preselected = selectScriptContracts([MAPPED_STORY, preselectedPath], {
      ...options,
      vitest: [preselectedGroup, REGISTRATION_GROUP],
      trustedStorySource: MAPPED_DATA,
    });
    assert.deepEqual(preselected.vitest, [
      preselectedGroup,
      REGISTRATION_GROUP,
    ]);
    assert.equal(
      preselected.vitest.filter(group => group === REGISTRATION_GROUP).length,
      1
    );
    const alreadySelected = selectScriptContracts(
      [MAPPED_STORY, REGISTRATION_TEST],
      { ...options, trustedStorySource: MAPPED_DATA }
    );
    assert.deepEqual(alreadySelected.vitest, [REGISTRATION_GROUP]);

    const previousRef = process.env.SOURCE_GUARD_TRUSTED_REF;
    process.env.SOURCE_GUARD_TRUSTED_REF = 'not-a-commit';
    try {
      assert.deepEqual(
        selectScriptContracts(
          [`${ROOT}selector-fixtures/views/OrdinaryView.tsx`],
          options
        ),
        { full: false, node: [], vitest: [] }
      );
    } finally {
      if (previousRef === undefined)
        delete process.env.SOURCE_GUARD_TRUSTED_REF;
      else process.env.SOURCE_GUARD_TRUSTED_REF = previousRef;
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  assert.throws(
    () =>
      parseStoryRegistrationMappings(
        "export const certConsumerStories = [['selector-fixtures/views/MappedView.tsx', 'mapped-view'], (() => { globalThis.__storyRegistrationExecuted = true; })()];"
      ),
    /malformed/u
  );
  assert.equal(globalThis.__storyRegistrationExecuted, undefined);
}

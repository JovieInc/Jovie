import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  compareWithBase,
  gapTouches,
  hasExport,
  parseChatToolIds,
  requiredEntryPoints,
  SCHEMA,
  summarize,
  validateRegistry,
} from './outcome-coverage.mjs';

const files = {
  'app/api/links/route.ts':
    'export async function POST() {}\nexport const PUT = handler;',
  'app/actions.ts': 'export { saveThing };',
  'tests/links.spec.ts':
    "test('adds a link and reads it back', () => {})\ntest('removes a link and reads it back', () => {})",
  'tests/merch.spec.ts': "test('creates merch options in db', () => {})",
};
const readFile = file => files[file] ?? null;

const coveredRegistry = (actions = []) => ({
  schema: SCHEMA,
  actions: [
    {
      id: 'links',
      core: true,
      entryPoints: ['app/api/links/route.ts#POST'],
      chatTools: ['proposeSocialLink'],
      checks: [
        {
          file: 'tests/links.spec.ts',
          test: 'adds a link and reads it back',
          runs: 'prod-postdeploy',
        },
      ],
    },
    {
      id: 'chat-merch',
      core: true,
      entryPoints: [],
      chatTools: ['createMerch'],
      checks: [
        {
          file: 'tests/merch.spec.ts',
          test: 'creates merch options in db',
          runs: 'merge',
          covers: ['createMerch'],
        },
      ],
    },
    ...actions,
  ],
});

const legacyRegistryWithGap = (actions = []) => ({
  schema: SCHEMA,
  actions: [
    coveredRegistry().actions[0],
    {
      id: 'chat-merch',
      core: true,
      entryPoints: [],
      chatTools: ['createMerch'],
      checks: [],
      gap: 'no check yet',
    },
    ...actions,
  ],
});

const context = {
  chatTools: ['proposeSocialLink', 'createMerch'],
  required: ['app/api/links/route.ts#POST'],
  readFile,
};

describe('validateRegistry', () => {
  it('passes a registry that maps every tool and mutation with outcome checks', () => {
    assert.deepEqual(validateRegistry(coveredRegistry(), context), []);
  });

  it('fails an action with no outcome check under the default zero-gap invariant', () => {
    const errors = validateRegistry(legacyRegistryWithGap(), context);
    assert.match(
      errors.join('\n'),
      /action chat-merch: has no outcome check \(zero-gap policy/
    );
  });

  it('allows legacy gaps only when allowGaps is explicitly enabled', () => {
    assert.deepEqual(
      validateRegistry(legacyRegistryWithGap(), context, { allowGaps: true }),
      []
    );
  });

  it('fails a chat tool with no action (the make-merch hole)', () => {
    const errors = validateRegistry(coveredRegistry(), {
      ...context,
      chatTools: [...context.chatTools, 'manageTasks'],
    });
    assert.match(errors.join('\n'), /chat tool manageTasks has no action/);
  });

  it('fails a core mutation with no action', () => {
    const errors = validateRegistry(coveredRegistry(), {
      ...context,
      required: [...context.required, 'app/actions.ts#saveThing'],
    });
    assert.match(errors.join('\n'), /core mutation app\/actions.ts#saveThing/);
  });

  it('fails a tool mapped twice, or one the chat route does not have', () => {
    const errors = validateRegistry(
      coveredRegistry([
        {
          id: 'chat-extra',
          chatTools: ['createMerch', 'ghostTool'],
          checks: [],
          gap: 'x',
        },
      ]),
      context,
      { allowGaps: true }
    );
    assert.match(errors.join('\n'), /createMerch is mapped twice/);
    assert.match(errors.join('\n'), /ghostTool is not in CHAT_ROUTE_TOOL_IDS/);
  });

  it('fails a check whose test title is not in its file', () => {
    const bad = coveredRegistry();
    bad.actions[0].checks[0].test = 'renamed test';
    assert.match(
      validateRegistry(bad, context).join('\n'),
      /"renamed test" is not in tests\/links.spec.ts/
    );
  });

  it('fails invalid check.covers bindings (empty, duplicate, or wrong action member)', () => {
    const emptyCovers = coveredRegistry();
    emptyCovers.actions[1].checks[0].covers = [];
    assert.match(
      validateRegistry(emptyCovers, context).join('\n'),
      /check covers must list unique members of this action/
    );

    const dupCovers = coveredRegistry();
    dupCovers.actions[1].checks[0].covers = ['createMerch', 'createMerch'];
    assert.match(
      validateRegistry(dupCovers, context).join('\n'),
      /check covers must list unique members of this action/
    );

    const wrongMember = coveredRegistry();
    wrongMember.actions[1].checks[0].covers = ['proposeSocialLink'];
    assert.match(
      validateRegistry(wrongMember, context).join('\n'),
      /check covers must list unique members of this action/
    );
  });

  it('fails a missing entry point export, a bad run kind, and a gap with a check', () => {
    const bad = coveredRegistry();
    bad.actions[0].entryPoints.push('app/api/links/route.ts#DELETE');
    bad.actions[0].checks[0].runs = 'sometimes';
    bad.actions[0].gap = 'stale';
    const text = validateRegistry(bad, context).join('\n');
    assert.match(text, /has no export DELETE handler/);
    assert.match(text, /runs "sometimes"/);
    assert.match(text, /drop its gap reason/);
  });

  it('fails an action with neither a check nor a gap reason', () => {
    const bad = legacyRegistryWithGap();
    delete bad.actions[1].gap;
    assert.match(
      validateRegistry(bad, context, { allowGaps: true }).join('\n'),
      /chat-merch: has no outcome check, so it needs a gap reason/
    );
  });
});

describe('compareWithBase (exact-action ratchet)', () => {
  it('skips when the base has no registry', () => {
    assert.deepEqual(compareWithBase(null, coveredRegistry()), []);
  });

  it('passes unchanged legacy registries', () => {
    assert.deepEqual(compareWithBase(coveredRegistry(), coveredRegistry()), []);
  });

  it('fails a new tool added to an action with no check', () => {
    const head = legacyRegistryWithGap();
    head.actions[1].chatTools.push('previewMerchOptions');
    assert.match(
      compareWithBase(legacyRegistryWithGap(), head).join('\n'),
      /new chat tool previewMerchOptions sits on chat-merch/
    );
  });

  it('fails a new tool added to an already-covered action without a new explicit covers check (no inherited green)', () => {
    const head = coveredRegistry();
    head.actions[0].chatTools.push('proposeSocialLinkRemoval');
    assert.match(
      compareWithBase(coveredRegistry(), head).join('\n'),
      /new chat tool proposeSocialLinkRemoval sits on links: add an explicit outcome check for this member/
    );
  });

  it('fails a new entry point added to an already-covered action without a new explicit covers check', () => {
    const head = coveredRegistry();
    head.actions[0].entryPoints.push('app/api/links/route.ts#PUT');
    assert.match(
      compareWithBase(coveredRegistry(), head).join('\n'),
      /new entry point app\/api\/links\/route\.ts#PUT sits on links: add an explicit outcome check for this member/
    );
  });

  it('fails when a new member is retroactively appended to an existing baseline check covers array', () => {
    const head = coveredRegistry();
    head.actions[1].chatTools.push('previewMerchOptions');
    head.actions[1].checks[0].covers.push('previewMerchOptions');
    assert.match(
      compareWithBase(coveredRegistry(), head).join('\n'),
      /new chat tool previewMerchOptions sits on chat-merch: add an explicit outcome check for this member/
    );
  });

  it('passes when a new tool on a covered action ships with a new check explicitly naming it in covers', () => {
    const head = coveredRegistry();
    head.actions[0].chatTools.push('proposeSocialLinkRemoval');
    head.actions[0].checks.push({
      file: 'tests/links.spec.ts',
      test: 'removes a link and reads it back',
      runs: 'pr',
      covers: ['proposeSocialLinkRemoval'],
    });
    assert.deepEqual(compareWithBase(coveredRegistry(), head), []);
  });

  it('fails a brand-new action unless every member is explicitly listed in covers on a new check', () => {
    const head = coveredRegistry([
      {
        id: 'chat-task',
        chatTools: ['manageTasks', 'archiveTasks'],
        checks: [
          {
            file: 'tests/links.spec.ts',
            test: 'removes a link and reads it back',
            runs: 'merge',
            covers: ['manageTasks'],
          },
        ],
      },
    ]);
    const text = compareWithBase(coveredRegistry(), head).join('\n');
    assert.doesNotMatch(text, /manageTasks/);
    assert.match(
      text,
      /new action chat-task chat tool archiveTasks has no explicit outcome check/
    );
  });

  it('fails moving an existing member into another covered action without a new explicit check', () => {
    const base = coveredRegistry();
    const head = coveredRegistry();
    head.actions[1].chatTools = [];
    head.actions[0].chatTools.push('createMerch');
    assert.match(
      compareWithBase(base, head).join('\n'),
      /moved chat tool createMerch to links: add an explicit outcome check for this member/
    );
  });

  it('fails when an explicitly covered member loses its explicit covers binding', () => {
    const base = coveredRegistry();
    const head = coveredRegistry();
    delete head.actions[1].checks[0].covers;
    assert.match(
      compareWithBase(base, head).join('\n'),
      /chat tool createMerch on chat-merch lost its explicit outcome check coverage/
    );
  });

  it('fails a new action with no check, and a growing gap list', () => {
    const head = legacyRegistryWithGap([
      { id: 'chat-task', chatTools: [], checks: [], gap: 'later' },
    ]);
    const text = compareWithBase(legacyRegistryWithGap(), head).join('\n');
    assert.match(text, /new action chat-task has no outcome check/);
    assert.match(text, /gap list grew from 1 to 2/);
  });

  it('passes closing a legacy gap with explicit outcome checks and rejects partial gap closure', () => {
    const partial = legacyRegistryWithGap();
    partial.actions[1].checks = [
      {
        file: 'tests/merch.spec.ts',
        test: 'creates merch options in db',
        runs: 'merge',
      },
    ];
    delete partial.actions[1].gap;
    assert.match(
      compareWithBase(legacyRegistryWithGap(), partial).join('\n'),
      /closed gap action chat-merch chat tool createMerch has no explicit outcome check/
    );

    const head = legacyRegistryWithGap();
    head.actions[1].checks = [
      {
        file: 'tests/merch.spec.ts',
        test: 'creates merch options in db',
        runs: 'merge',
        covers: ['createMerch'],
      },
    ];
    delete head.actions[1].gap;
    assert.deepEqual(compareWithBase(legacyRegistryWithGap(), head), []);
  });
});

describe('helpers', () => {
  it('parses the chat tool inventory', () => {
    assert.deepEqual(
      parseChatToolIds(
        'export const CHAT_ROUTE_TOOL_IDS = [\n  // c\n  \'a\',\n  "b",\n] as const;'
      ),
      ['a', 'b']
    );
    assert.throws(() => parseChatToolIds('nothing'), /not found/);
  });

  it('lists only non-deferred writes from the launch inventory', () => {
    assert.deepEqual(
      requiredEntryPoints({
        inventory: [
          {
            source: 'a.ts',
            kind: 'handler',
            surface: 'account',
            methods: ['GET', 'OPTIONS', 'POST'],
          },
          {
            source: 'b.ts',
            kind: 'handler',
            surface: 'deferred',
            methods: ['POST'],
          },
          {
            source: 'c.ts',
            kind: 'action',
            surface: 'profile-links',
            export: 'save',
          },
          { source: 'd.tsx', kind: 'page', surface: 'account', methods: [] },
        ],
      }),
      ['a.ts#POST', 'c.ts#save']
    );
  });

  it('recognizes export forms', () => {
    assert.ok(hasExport(files['app/api/links/route.ts'], 'POST'));
    assert.ok(hasExport(files['app/api/links/route.ts'], 'PUT'));
    assert.ok(hasExport(files['app/actions.ts'], 'saveThing'));
    assert.ok(!hasExport(files['app/api/links/route.ts'], 'POS'));
  });

  it('summarizes and warns on changes to gap actions', () => {
    const reg = legacyRegistryWithGap([
      {
        id: 'release-create',
        core: true,
        entryPoints: ['app/actions.ts#saveThing'],
        checks: [],
        gap: 'slice 2',
      },
    ]);
    assert.deepEqual(summarize(reg), {
      actions: 3,
      covered: 1,
      gaps: 2,
      coreGaps: ['chat-merch', 'release-create'],
      chatTools: 2,
      chatToolsChecked: 1,
    });
    assert.deepEqual(gapTouches(reg, ['app/actions.ts', 'other.ts']), [
      'app/actions.ts changed, and release-create still has no outcome check (slice 2): add the check in this PR',
    ]);
  });
});

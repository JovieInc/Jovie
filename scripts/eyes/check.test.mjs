import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { routeChangedFiles } from '../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { reviewImage } from '../../apps/web/lib/agent-os/visual-defects/review-image.ts';
import { reviewCaptures } from './check.mjs';
import { expandTargets, selectScreens } from './plan.mjs';
import {
  advisoryMessage,
  exitCode,
  makeReceipt,
  parsePrNote,
  prNote,
  validateReceipt,
} from './receipt.mjs';

const checkout = {
  head: 'a'.repeat(40),
  base: 'b'.repeat(40),
  routes: ['/customers'],
  stories: [],
  missing: [],
};
const fact = {
  category: 'affordance-no-behavior',
  severity: 'high',
  confidence: 0.8,
  finding: 'Customers displays a chevron that opens no menu.',
};
const captureTargets = ['desktop', 'mobile'].map(viewport => ({
  route: '/customers',
  source: '/customers',
  persona: null,
  viewport,
  path: `${viewport}.png`,
  status: 'captured',
  captureMs: 100,
}));
const image = async target => ({
  bytes: Buffer.from(target.path),
  path: target.path,
});
const model = 'openai/gpt-6-luna';

test('the required PR visual router treats the checklist as non-rendering without hiding UI changes', () => {
  const checklist = 'apps/web/lib/agent-os/visual-defects/checklist.ts';
  assert.equal(routeChangedFiles([checklist]).reason, 'no-ui-change');
  const plan = routeChangedFiles([
    checklist,
    'apps/web/app/(marketing)/values/page.tsx',
  ]);
  assert.deepEqual(plan.routes, ['/values']);
  assert.equal(plan.missingCoverage, undefined);
});

test('selects exact App Router routes and colocated Storybook states without guessing unrelated pages', () => {
  const page = 'apps/web/app/(marketing)/customers/page.tsx';
  const component = 'packages/ui/atoms/button.tsx';
  const story = 'packages/ui/atoms/button.states.stories.tsx';
  const otherStory = 'packages/ui/atoms/label.stories.tsx';
  const explicitStory = 'apps/web/components/widgets/Drawer.stories.tsx';
  const unknown = 'apps/web/components/molecules/NewWithoutStory.tsx';
  const plan = selectScreens(
    [
      page,
      component,
      explicitStory,
      unknown,
      'apps/web/app/api/foo/route.ts',
      'packages/ui/atoms/button.test.tsx',
    ],
    [page, component, story, otherStory, unknown, explicitStory]
  );
  assert.deepEqual(plan, {
    routes: ['/', '/customers'],
    stories: [explicitStory, story],
    missing: [unknown],
  });
  assert.deepEqual(
    expandTargets(plan, {
      button: {
        type: 'story',
        id: 'atoms-button--disabled',
        importPath: `../../${story}`,
      },
      drawer: {
        type: 'story',
        id: 'widgets-drawer--open',
        importPath: './components/widgets/Drawer.stories.tsx',
      },
      docs: {
        type: 'docs',
        id: 'atoms-button--docs',
        importPath: `../../${story}`,
      },
      label: {
        type: 'story',
        id: 'atoms-label--default',
        importPath: `../../${otherStory}`,
      },
    }),
    {
      targets: [
        { route: '/', source: '/' },
        { route: '/customers', source: '/customers' },
        {
          route: '/iframe.html?id=atoms-button--disabled&viewMode=story',
          source: story,
        },
        {
          route: '/iframe.html?id=widgets-drawer--open&viewMode=story',
          source: explicitStory,
        },
      ],
      missingStories: [],
    }
  );
  assert.deepEqual(expandTargets(plan).missingStories, [explicitStory, story]);
});

test('uses the existing public and stateful route owners; unrelated code is not UI', () => {
  const plan = selectScreens(
    [
      'apps/web/app/(marketing)/values/page.tsx',
      'apps/web/lib/chat/message-text.ts',
      'scripts/eyes/check.mjs',
    ],
    []
  );
  assert.deepEqual(plan.routes, ['/app/chat', '/values']);
  assert.deepEqual(plan.missing, ['apps/web/lib/chat/message-text.ts']);
  assert.deepEqual(selectScreens(['README.md', 'scripts/eyes/check.mjs'], []), {
    routes: [],
    stories: [],
    missing: [],
  });
});

test('one shared checklist review per changed viewport: severe red, compliant green', async () => {
  for (const broken of [true, false]) {
    const calls = [];
    let now = 0;
    const screens = await reviewCaptures(captureTargets, {
      image,
      clock: () => (now += 17),
      reviewer: {
        model,
        review: (path, context) =>
          reviewImage(path, {
            model,
            context,
            strict: true,
            transport: async request => {
              calls.push(request.images);
              assert.match(request.prompt, /chevron/);
              assert.match(request.prompt, /dark mode, synthetic fixture/);
              return JSON.stringify({ findings: broken ? [fact] : [] });
            },
          }),
      },
    });
    assert.deepEqual(calls, [['desktop.png'], ['mobile.png']]);
    const receipt = makeReceipt(checkout, screens, [], 250);
    assert.equal(validateReceipt(checkout, receipt), null);
    assert.equal(exitCode(receipt.status), broken ? 1 : 0);
    assert.equal(exitCode(receipt.status, true), 0);
    assert.deepEqual(receipt.models, [model]);
    assert.equal(receipt.costUsd, 0);
    assert.equal(receipt.costBasis, 'included-subscription');
    assert.equal(receipt.latencyMs, 250);
    assert.deepEqual(
      screens.map(screen => [screen.width, screen.captureMs, screen.reviewMs]),
      [
        [1440, 100, 17],
        [390, 100, 17],
      ]
    );
    const posted = parsePrNote(prNote(receipt));
    assert.equal(validateReceipt(checkout, posted), null);
    assert.doesNotMatch(JSON.stringify(posted), /opens no menu|desktop.png/);
  }
});

test('capture-only, malformed or missing reviews never imply pass', async () => {
  const captureOnly = await reviewCaptures(captureTargets, { image });
  const unscored = makeReceipt(checkout, captureOnly, [], 250);
  assert.equal(unscored.status, 'unscored');
  assert.equal(unscored.costBasis, 'no-model-calls');
  assert.equal(exitCode(unscored.status), 2);
  assert.match(advisoryMessage(checkout, unscored), /^unscored/);
  let calls = 0;
  const screens = await reviewCaptures(captureTargets, {
    image,
    reviewer: {
      model,
      review: path =>
        reviewImage(path, {
          strict: true,
          transport: async () => {
            calls++;
            return '{"findings":[{"finding":"bad","confidence":"0.9"}]}';
          },
        }),
    },
  });
  assert.equal(calls, 1);
  assert.equal(makeReceipt(checkout, screens, [], 250).status, 'unavailable');
  assert.equal(
    makeReceipt(checkout, [], ['/customers'], 250).status,
    'unavailable'
  );
  assert.equal(advisoryMessage(checkout, null), 'missing receipt');
});

test('recomputes the receipt verdict and rejects stale, incomplete, or unrelated evidence', async () => {
  const screens = await reviewCaptures(captureTargets, { image });
  const receipt = makeReceipt(checkout, screens, [], 250);
  assert.match(
    validateReceipt({ ...checkout, head: 'c'.repeat(40) }, receipt),
    /exact head/
  );
  assert.match(
    validateReceipt({ ...checkout, base: 'c'.repeat(40) }, receipt),
    /merge base/
  );
  assert.match(
    validateReceipt(checkout, { ...receipt, status: 'clean' }),
    /verdict/
  );
  assert.match(
    validateReceipt(checkout, {
      ...receipt,
      screens: [screens[0], screens[0]],
    }),
    /viewport/
  );
  assert.match(
    validateReceipt(checkout, {
      ...receipt,
      screens: screens.map(screen => ({ ...screen, route: '/pricing' })),
    }),
    /unplanned/
  );
  assert.match(
    validateReceipt(checkout, { ...receipt, screens: [] }),
    /omitted/
  );
  assert.match(
    validateReceipt(checkout, { ...receipt, latencyMs: 99 }),
    /metrics/
  );
  assert.throws(
    () => parsePrNote(`${prNote(receipt)}\n${prNote(receipt)}`),
    /expected one/
  );
});

test('advisory CLI does not reject a push when receipt, event, or Git lookup is unavailable', () => {
  const result = spawnSync(
    process.execPath,
    [
      '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      'scripts/eyes/check.mjs',
      '--advisory',
      '--head',
      'not-a-revision',
    ],
    { encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /advisory: unable to validate receipt/);
});

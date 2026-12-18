import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGoldenPathLinearIssue } from '../golden-path-intake.mjs';
import {
  AUTOFIX_ESCALATION_MARKER,
  AUTOFIX_LAUNCH_MARKER,
  AUTOFIX_PR_MARKER,
  autofixBranchPrefix,
  buildAutofixPrompt,
  buildMergeGateReceipt,
  buildProdProbeChatPayload,
  buildProdProbeReceipt,
  classifyChangedPaths,
  cursorAuthHeader,
  evaluateBillingHealth,
  evaluateChatFirstMessage,
  evaluateClaimUnauth,
  evaluateHomepageHtml,
  evaluateProdProbe,
  evaluateStripeWebhookLiveness,
  evaluateWaitlistUnauth,
  executeAutofix,
  findFingerprintPrs,
  findOpenAutofixPr,
  findOwnedAgentRecords,
  findOwnedAgents,
  GOLDEN_PATH_AUTOFIX_MAX_ATTEMPTS,
  GOLDEN_PATH_CURSOR_LIST_MAX_PAGES,
  GOLDEN_PATH_LOCK_SCHEMA,
  GOLDEN_PATH_LOCK_SELF_TEST_FILES,
  MERGE_GATE_TEST_FILES,
  planAutofix,
  validateReceipt,
} from '../golden-path-lock.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const COMPLETE_CHAT_STREAM = [
  { type: 'start', messageId: 'assistant-1' },
  { type: 'text-start', id: 'text-1' },
  { type: 'text-delta', id: 'text-1', delta: 'Hello.' },
  { type: 'text-end', id: 'text-1' },
  { type: 'finish', finishReason: 'stop' },
]
  .map(event => `data: ${JSON.stringify(event)}\n\n`)
  .join('');

describe('golden-path lock test files', () => {
  it('keeps merge-gate files inside the web package', () => {
    expect(MERGE_GATE_TEST_FILES.length).toBeGreaterThan(0);
    for (const file of MERGE_GATE_TEST_FILES) {
      expect(file.startsWith('apps/web/tests/unit/')).toBe(true);
    }
  });

  it('runs both lock behavior and workflow contract tests in the required self gate', () => {
    expect(GOLDEN_PATH_LOCK_SELF_TEST_FILES).toEqual([
      'lib/__tests__/golden-path-lock.test.mjs',
      'lib/__tests__/golden-path-prod-autofix-workflow-contract.test.mjs',
      'lib/__tests__/golden-path-source-scope.test.mjs',
      'lib/__tests__/golden-path-source-scope-edges.test.mjs',
    ]);
  });
});

describe('golden-path lock classifier', () => {
  it('marks chat, start, waitlist, checkout, claim, and homepage CTA paths', () => {
    const classified = classifyChangedPaths([
      'apps/web/app/api/chat/onboarding-handler.ts',
      'apps/web/app/(dynamic)/start/page.tsx',
      'apps/web/app/start/page.tsx',
      'apps/web/app/api/waitlist/route.ts',
      'apps/web/app/onboarding/checkout/OnboardingCheckoutClient.tsx',
      'apps/web/app/claim/page.tsx',
      'apps/web/data/homepageStartCta.ts',
      'apps/web/data/homepageFrontDoorCta.ts',
      'README.md',
    ]);
    expect(classified.touchesGoldenPath).toBe(true);
    expect(classified.matched).toEqual([
      'apps/web/app/api/chat/onboarding-handler.ts',
      'apps/web/app/(dynamic)/start/page.tsx',
      'apps/web/app/start/page.tsx',
      'apps/web/app/api/waitlist/route.ts',
      'apps/web/app/onboarding/checkout/OnboardingCheckoutClient.tsx',
      'apps/web/app/claim/page.tsx',
      'apps/web/data/homepageStartCta.ts',
      'apps/web/data/homepageFrontDoorCta.ts',
    ]);
  });

  it('verifies every live Golden Path surface exists on disk and triggers touchesGoldenPath', () => {
    const liveGoldenPathFiles = [
      'apps/web/components/homepage/HomepageEditorial.tsx',
      'apps/web/data/homepageStartCta.ts',
      'apps/web/app/(dynamic)/start/page.tsx',
      'apps/web/components/features/onboarding/OnboardingChat.tsx',
      'apps/web/components/features/onboarding/ChatProposeCheckoutCard.tsx',
      'apps/web/app/(auth)/signup/SignUpPageClient.tsx',
      'apps/web/app/(auth)/signin/SignInPageClient.tsx',
      'apps/web/app/claim/page.tsx',
      'apps/web/app/claim/agent/[draftId]/AgentClaimScreen.tsx',
      'apps/web/app/onboarding/checkout/OnboardingCheckoutClient.tsx',
      'apps/web/app/[username]/_components/PublicClaimBanner.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.tsx',
    ];
    for (const relPath of liveGoldenPathFiles) {
      expect(
        readFileSync(join(REPO_ROOT, relPath), 'utf8').length
      ).toBeGreaterThan(0);
      expect(classifyChangedPaths([relPath]).touchesGoldenPath).toBe(true);
    }
  });

  it('still records docs-only diffs without treating them as a skip', () => {
    const classified = classifyChangedPaths(['docs/launch/LAUNCH_GATES.md']);
    expect(classified.touchesGoldenPath).toBe(false);
    expect(classified.changed).toEqual(['docs/launch/LAUNCH_GATES.md']);
  });
});

describe('golden-path lock evaluators', () => {
  it('sends the anonymous first-message probe in the current UIMessage envelope', () => {
    expect(buildProdProbeChatPayload()).toEqual({
      mode: 'onboarding',
      messages: [
        {
          id: 'golden-path-lock-probe',
          role: 'user',
          parts: [{ type: 'text', text: 'Hi.' }],
        },
      ],
    });
  });

  it('accepts the homepage link claim submitting to /start (Tim 2026-09-28)', () => {
    const claim = `<form action="/start" method="get"><span>jov.ie/</span>
      <input name="handle" placeholder="you" /><button type="submit">Claim</button></form>`;
    expect(evaluateHomepageHtml(claim)).toMatchObject({
      id: 'homepage-cta',
      ok: true,
      reason: expect.stringContaining('link claim'),
    });
    // A claim that does not submit to /start is not a conversion.
    expect(
      evaluateHomepageHtml(
        '<form action="/signup"><span>jov.ie/</span><button>Claim</button></form>'
      )
    ).toMatchObject({ ok: false });
    expect(
      evaluateHomepageHtml(
        '<form action="/start"><span>jov.ie/</span><button>Claim it now</button></form>'
      )
    ).toMatchObject({ ok: false });
  });

  it('requires the JOV-5864 name search as the homepage conversion', () => {
    const certified = `<form action="/start"><input placeholder="Search your name" /><button>Find me</button></form>`;
    expect(evaluateHomepageHtml(certified)).toMatchObject({
      id: 'homepage-cta',
      ok: true,
    });
    expect(
      evaluateHomepageHtml(
        '<a href="/start?starter_prompt=Hey">Get started</a>'
      )
    ).toMatchObject({
      ok: false,
    });
    expect(
      evaluateHomepageHtml(
        '<input placeholder="Search your name" /><button>Find me</button>'
      )
    ).toMatchObject({
      ok: false,
      reason: expect.stringContaining('/start'),
    });
    expect(
      evaluateHomepageHtml(
        '<a href="/start">Find yourself</a><input placeholder="Search your name" />'
      )
    ).toMatchObject({
      ok: false,
    });
    expect(
      evaluateHomepageHtml(
        '<a href="/start">Find yourself</a><button>Find me</button>'
      )
    ).toMatchObject({
      ok: false,
    });
    expect(
      evaluateHomepageHtml('<a href="https://jov.ie/waitlist">Find me</a>')
    ).toMatchObject({
      ok: false,
    });
    expect(evaluateHomepageHtml('')).toMatchObject({ ok: false });
  });

  it('accepts the certified waitlist-gated front door (JOV-6794)', () => {
    const gated = `<a href="/signup">Claim your profile</a>`;
    expect(evaluateHomepageHtml(gated)).toMatchObject({
      id: 'homepage-cta',
      ok: true,
      reason: expect.stringContaining('waitlist-gated'),
    });
    // Gated label without the /signup handoff is still a drift failure.
    const plainGatedLabel = `<${'button'}>Claim your profile</${'button'}>`;
    expect(evaluateHomepageHtml(plainGatedLabel)).toMatchObject({
      ok: false,
    });
    // A bare /signup link without the certified CTA label is also a failure.
    expect(
      evaluateHomepageHtml('<a href="/signup">Get started</a>')
    ).toMatchObject({ ok: false });
    // An uncertified waitlist wall remains forbidden.
    expect(
      evaluateHomepageHtml('<a href="/waitlist">Claim your profile</a>')
    ).toMatchObject({ ok: false });
  });

  it('accepts the open claim front door: "Claim your profile" linking to /start', () => {
    // Shape of the production hero once the on-page invitation form is gone:
    // the shared claim-profile intent renders one link into /start.
    const open = `<a class="btn" data-testid="homepage-primary-cta" href="/start"><span>Claim your profile</span></a>`;
    expect(evaluateHomepageHtml(open)).toEqual({
      id: 'homepage-cta',
      ok: true,
      reason: 'found claim CTA "Claim your profile" linking to /start',
    });
    // The label and a /start link in different controls is not the claim CTA.
    expect(
      evaluateHomepageHtml(
        '<a href="/start">Get started</a><button>Claim your profile</button>'
      )
    ).toMatchObject({ ok: false });
    expect(
      evaluateHomepageHtml(
        '<a href="/start">Get started</a><a href="/pricing">Claim your profile</a>'
      )
    ).toMatchObject({ ok: false });
    // The invitation form production served on 2026-11-13 has no way into /start.
    expect(
      evaluateHomepageHtml(
        '<form data-testid="waitlist-role-form" aria-label="Jovie opens by invitation"><button>Request an invitation</button></form>'
      )
    ).toMatchObject({ ok: false });
  });

  it('fails 401 and fake rate-limit copy on logged-out first message', () => {
    expect(
      evaluateChatFirstMessage({ status: 401, body: { error: 'Unauthorized' } })
    ).toMatchObject({
      ok: false,
      reason: expect.stringContaining('401'),
    });
    expect(
      evaluateChatFirstMessage({
        status: 200,
        body: { error: 'Too many messages were sent.' },
      })
    ).toMatchObject({
      ok: false,
      reason: expect.stringContaining('fake rate-limit'),
    });
    expect(
      evaluateChatFirstMessage({
        status: 403,
        body: { errorCode: 'TURNSTILE_REQUIRED' },
      })
    ).toMatchObject({
      ok: false,
      inconclusive: true,
      reason: expect.stringContaining('post-challenge'),
    });
    expect(
      evaluateChatFirstMessage({
        status: 200,
        body: COMPLETE_CHAT_STREAM,
      })
    ).toMatchObject({
      ok: true,
    });
    expect(
      evaluateChatFirstMessage({ status: 200, body: '{"ok":true}' })
    ).toMatchObject({
      ok: false,
      reason: expect.stringContaining('finish event'),
    });
    expect(
      evaluateChatFirstMessage({
        status: 200,
        body: [
          'data: { "type": "error", "errorText": "stream failed" }\n\n',
          'data: { "type": "finish", "finishReason": "stop" }\n\n',
        ].join(''),
      })
    ).toMatchObject({
      ok: false,
      reason: expect.stringContaining('error event'),
    });
  });

  it('rejects malformed and incomplete SSE frames even after a valid finish', () => {
    const finish = 'data: {"type":"finish","finishReason":"stop"}\n\n';
    const invalidFrames = [
      'data: {"type": "not-json",\n\n',
      'data: [ {"type":"text-delta"} ]\n\n',
      'data: null\n\n',
      'data: {"type":"text-delta"}',
      'data: {"type":"text-delta"}\n',
    ];

    for (const invalidFrame of invalidFrames) {
      expect(
        evaluateChatFirstMessage({
          status: 200,
          body: `${finish}${invalidFrame}`,
        })
      ).toMatchObject({
        ok: false,
        reason: expect.stringContaining('malformed or unterminated'),
      });
    }
  });

  it('accepts an explicit protocol DONE sentinel after a clean finish', () => {
    expect(
      evaluateChatFirstMessage({
        status: 200,
        body: `${COMPLETE_CHAT_STREAM}data: [DONE]\n\n`,
      })
    ).toMatchObject({ ok: true });
  });

  it('accepts finish-like text inside a data event without treating it as control', () => {
    const body = [
      `data: ${JSON.stringify({
        type: 'text-delta',
        id: 'text-1',
        delta:
          'The literal "type":"finish" and CHAT_STREAM_FAILED are only message text.',
      })}\n\n`,
      'data: {"type":"finish","finishReason":"stop"}\n\n',
    ].join('');

    expect(evaluateChatFirstMessage({ status: 200, body })).toMatchObject({
      ok: true,
    });
  });

  it('requires unauthenticated waitlist writes to 401', () => {
    expect(evaluateWaitlistUnauth({ status: 401 })).toMatchObject({ ok: true });
    expect(evaluateWaitlistUnauth({ status: 200 })).toMatchObject({
      ok: false,
    });
  });

  it('requires unauthenticated claim writes to 401', () => {
    expect(evaluateClaimUnauth({ status: 401 })).toMatchObject({ ok: true });
    expect(evaluateClaimUnauth({ status: 200 })).toMatchObject({ ok: false });
  });

  it('requires billing health 200 healthy:true', () => {
    expect(
      evaluateBillingHealth({ status: 200, body: { healthy: true } })
    ).toMatchObject({ ok: true });
    expect(
      evaluateBillingHealth({ status: 503, body: { healthy: false } })
    ).toMatchObject({ ok: false });
    expect(evaluateBillingHealth({ status: 404 })).toMatchObject({ ok: false });
  });

  it('requires unsigned Stripe webhooks to 400', () => {
    expect(evaluateStripeWebhookLiveness({ status: 400 })).toMatchObject({
      ok: true,
    });
    expect(evaluateStripeWebhookLiveness({ status: 500 })).toMatchObject({
      ok: false,
    });
    expect(evaluateStripeWebhookLiveness({ status: 404 })).toMatchObject({
      ok: false,
    });
  });

  it('aggregates the live-path checks including claim, billing, and Stripe', () => {
    const liveExtras = {
      claimStatus: 401,
      billingStatus: 200,
      billingBody: { healthy: true },
      stripeWebhookStatus: 400,
    };
    const ok = evaluateProdProbe({
      homepageHtml:
        '<a href="/start">Find yourself</a><input placeholder="Search your name" /><button>Find me</button>',
      chatStatus: 200,
      chatBody: COMPLETE_CHAT_STREAM,
      waitlistStatus: 401,
      ...liveExtras,
    });
    expect(ok.ok).toBe(true);
    expect(ok.checks).toHaveLength(6);

    const challengeOnly = evaluateProdProbe({
      homepageHtml:
        '<a href="/start">Find yourself</a><input placeholder="Search your name" /><button>Find me</button>',
      chatStatus: 403,
      chatBody: { errorCode: 'TURNSTILE_REQUIRED' },
      waitlistStatus: 401,
      ...liveExtras,
    });
    expect(challengeOnly.ok).toBe(false);
    expect(
      challengeOnly.checks.find(
        check => check.id === 'logged-out-first-message'
      )
    ).toMatchObject({ ok: false, inconclusive: true });

    const broken = evaluateProdProbe({
      homepageHtml:
        '<a href="/start">Find yourself</a><input placeholder="Search your name" /><button>Find me</button>',
      chatStatus: 401,
      chatBody: { error: 'Unauthorized' },
      waitlistStatus: 401,
      ...liveExtras,
    });
    expect(broken.ok).toBe(false);
    expect(
      broken.checks.find(check => check.id === 'logged-out-first-message')?.ok
    ).toBe(false);
  });
});

describe('golden-path lock receipts', () => {
  it('rejects stub or skipped receipts', () => {
    expect(validateReceipt(null).ok).toBe(false);
    expect(
      validateReceipt({
        schema: GOLDEN_PATH_LOCK_SCHEMA,
        mode: 'merge-gate',
        ok: true,
        skipped: true,
        checks: [],
      }).ok
    ).toBe(false);
    expect(
      validateReceipt({
        schema: GOLDEN_PATH_LOCK_SCHEMA,
        mode: 'prod-probe',
        ok: true,
        stub: true,
        checks: [],
      }).ok
    ).toBe(false);
  });

  it('accepts a real merge-gate receipt that always ran', () => {
    const receipt = buildMergeGateReceipt({
      ok: true,
      classification: classifyChangedPaths(['apps/web/app/start/page.tsx']),
      checks: [
        {
          id: 'merge-gate-product-tests',
          ok: true,
          reason: 'vitest passed',
        },
      ],
    });
    expect(receipt.alwaysRan).toBe(true);
    expect(receipt.skipped).toBe(false);
    expect(receipt.testFiles).toEqual([...MERGE_GATE_TEST_FILES]);
    expect(validateReceipt(receipt)).toEqual({ ok: true, errors: [] });
  });

  it('accepts a real prod-probe receipt', () => {
    const evaluated = evaluateProdProbe({
      homepageHtml:
        '<a href="/start">Find yourself</a><input placeholder="Search your name" /><button>Find me</button>',
      chatStatus: 200,
      chatBody: COMPLETE_CHAT_STREAM,
      waitlistStatus: 401,
      claimStatus: 401,
      billingStatus: 200,
      billingBody: { healthy: true },
      stripeWebhookStatus: 400,
    });
    const receipt = buildProdProbeReceipt({
      ok: evaluated.ok,
      checks: evaluated.checks,
    });
    expect(receipt.fingerprint).toBe('golden-path-lock:prod:ok');
    expect(receipt.inconclusive).toBe(false);
    expect(validateReceipt(receipt)).toEqual({ ok: true, errors: [] });
  });

  it('records a challenge-only chat check as inconclusive and never passing', () => {
    const receipt = buildProdProbeReceipt({
      ok: true,
      checks: [
        {
          id: 'logged-out-first-message',
          ok: false,
          inconclusive: true,
          reason: 'probe reached Turnstile without a valid token',
        },
      ],
    });

    expect(receipt).toMatchObject({
      ok: false,
      inconclusive: true,
      fingerprint: 'golden-path-lock:prod:inconclusive',
    });
    expect(validateReceipt(receipt)).toEqual({ ok: true, errors: [] });
    expect(validateReceipt({ ...receipt, ok: true }).ok).toBe(false);
    expect(validateReceipt({ ...receipt, inconclusive: false }).ok).toBe(false);
  });

  it('rejects an inconclusive receipt flag without an inconclusive check', () => {
    const receipt = buildProdProbeReceipt({
      ok: false,
      checks: [
        {
          id: 'logged-out-first-message',
          ok: false,
          reason: 'rate limiter unavailable',
        },
      ],
    });

    expect(validateReceipt({ ...receipt, inconclusive: true }).ok).toBe(false);
  });
});

describe('golden-path lock autofix planner', () => {
  it('fails closed when CURSOR_API_KEY is missing', () => {
    const plan = planAutofix({
      cursorApiKey: '',
      fingerprint: 'golden-path-lock:prod:logged-out-first-message',
      checks: [
        {
          id: 'logged-out-first-message',
          ok: false,
          reason: 'logged-out /start first message returned 401',
        },
      ],
    });
    expect(plan).toMatchObject({
      action: 'fail_closed',
      reason: 'missing_cursor_api_key',
    });
  });

  it('does not plan autofix for an inconclusive-only probe', () => {
    const checks = [
      {
        id: 'logged-out-first-message',
        ok: false,
        inconclusive: true,
        reason:
          'Turnstile was reached, but the post-challenge path was not tested',
      },
    ];
    const plan = planAutofix({
      cursorApiKey: 'available-but-not-needed',
      fingerprint: 'golden-path-lock:prod:inconclusive',
      checks,
    });

    expect(plan).toMatchObject({
      action: 'fail_closed',
      reason: 'probe_inconclusive',
    });
    expect(buildAutofixPrompt({ fingerprint: 'x', checks })).not.toContain(
      'Turnstile was reached'
    );
  });

  it('refuses a direct inconclusive autofix command before credential lookup', () => {
    const directory = mkdtempSync(join(tmpdir(), 'golden-path-inconclusive-'));
    const receiptPath = join(directory, 'receipt.json');
    const receipt = buildProdProbeReceipt({
      ok: false,
      checks: [
        {
          id: 'logged-out-first-message',
          ok: false,
          inconclusive: true,
          reason: 'Turnstile was reached without a valid token',
        },
      ],
    });
    writeFileSync(receiptPath, `${JSON.stringify(receipt)}\n`);

    try {
      const result = spawnSync(
        process.execPath,
        [
          resolve(REPO_ROOT, 'scripts/golden-path-lock.mjs'),
          'autofix',
          '--receipt',
          receiptPath,
        ],
        {
          encoding: 'utf8',
          env: { ...process.env, CURSOR_API_KEY: '' },
        }
      );

      expect(result.status).toBe(1);
      expect(result.stderr).toContain('no autofix was attempted');
      expect(result.stderr).not.toContain('CURSOR_API_KEY is missing');
      expect(result.stderr).not.toContain('Linear intake');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('keeps a real failure actionable when another check is inconclusive', () => {
    const checks = [
      {
        id: 'logged-out-first-message',
        ok: false,
        inconclusive: true,
        reason:
          'Turnstile was reached, but the post-challenge path was not tested',
      },
      {
        id: 'waitlist-after-auth',
        ok: false,
        reason: 'unauthenticated waitlist write returned 500',
      },
    ];
    const plan = planAutofix({
      cursorApiKey: 'available',
      fingerprint: 'golden-path-lock:prod:waitlist-after-auth',
      checks,
    });

    expect(plan.action).toBe('launch');
    const prompt = buildAutofixPrompt({ fingerprint: 'x', checks });
    const failedCheckSection = prompt
      .split('Failed checks:\n')[1]
      .split('\n\n')[0];
    expect(failedCheckSection).toContain('waitlist-after-auth');
    expect(failedCheckSection).not.toContain('logged-out-first-message');
    expect(prompt).toContain(JSON.stringify(buildProdProbeChatPayload()));
    expect(prompt).toContain('supplies no Turnstile token');
    expect(prompt).toContain('Do not bypass or weaken Turnstile');
    expect(prompt).not.toContain(
      '{"messages":[{"role":"user","content":"hi"}]}'
    );
  });

  it('dedups when an agent already owns the fingerprint', () => {
    const plan = planAutofix({
      cursorApiKey: 'key',
      existingAgentIds: ['bc-1'],
      fingerprint: 'golden-path-lock:prod:logged-out-first-message',
    });
    expect(plan).toMatchObject({
      action: 'dedup',
      existingAgentIds: ['bc-1'],
    });
  });

  it('launches Cursor-direct with autoCreatePr on main', () => {
    const checks = [
      {
        id: 'logged-out-first-message',
        ok: false,
        reason: 'logged-out /start first message returned 401',
      },
    ];
    const plan = planAutofix({
      cursorApiKey: 'key',
      fingerprint: 'golden-path-lock:prod:logged-out-first-message',
      checks,
      origin: 'https://jov.ie',
    });
    expect(plan.action).toBe('launch');
    expect(plan.request.source).toEqual({
      repository: 'https://github.com/JovieInc/Jovie',
      ref: 'main',
    });
    expect(plan.request.target.autoCreatePr).toBe(true);
    expect(plan.request.prompt.text).toContain('not 401');
    expect(plan.request.prompt.text).toContain('Too many messages');
    expect(buildAutofixPrompt({ fingerprint: 'x', checks })).toContain(
      'Tell Gem she missed this'
    );
  });

  it('names the open claim CTA as a certified front door in the autofix prompt', () => {
    const prompt = buildAutofixPrompt({
      fingerprint: 'x',
      checks: [{ id: 'homepage-cta', ok: false, reason: 'missing' }],
    });
    expect(prompt).toContain(
      'claim CTA "Claim your profile" linking to /start'
    );
    expect(prompt).toContain('Never revert an open claim CTA');
  });

  it('matches owned agents by fingerprint and encodes Basic auth', () => {
    expect(
      findOwnedAgents(
        [
          {
            id: 'bc-1',
            prompt: 'golden-path-lock:prod:logged-out-first-message',
          },
        ],
        'golden-path-lock:prod:logged-out-first-message'
      )
    ).toEqual(['bc-1']);
    expect(cursorAuthHeader('abc')).toBe(
      `Basic ${Buffer.from('abc:', 'utf8').toString('base64')}`
    );
  });
});

describe('golden-path Linear-only intake', () => {
  // Mocked 429s use the real persistent cooldown helper. Keep their state
  // local to each case so repeated qualification runs still reach the mocks.
  let cooldownStateDir;
  let previousCooldownStateDir;

  beforeEach(() => {
    previousCooldownStateDir = process.env.LINEAR_COOLDOWN_STATE_DIR;
    cooldownStateDir = mkdtempSync(join(tmpdir(), 'golden-path-linear-test-'));
    process.env.LINEAR_COOLDOWN_STATE_DIR = cooldownStateDir;
  });

  afterEach(() => {
    if (previousCooldownStateDir === undefined) {
      delete process.env.LINEAR_COOLDOWN_STATE_DIR;
    } else {
      process.env.LINEAR_COOLDOWN_STATE_DIR = previousCooldownStateDir;
    }
    rmSync(cooldownStateDir, { recursive: true, force: true });
  });

  const searchEmpty = () =>
    new Response(
      JSON.stringify({
        data: {
          team: {
            states: {
              nodes: [
                { id: 'todo-state', name: 'Todo' },
                { id: 'backlog-state', name: 'Backlog' },
              ],
            },
          },
          issues: { nodes: [] },
        },
      })
    );

  it('creates exactly one canonical Linear record in Backlog, where admission takes it (JOV-5966)', async () => {
    const fetchImpl = vi.fn(async (_input, init) => {
      const payload = JSON.parse(String(init.body));
      if (payload.query.includes('FindIssueByFingerprint')) {
        return searchEmpty();
      }
      expect(payload.query).toContain('mutation CreateDedupedLinearIssue');
      expect(payload.variables).toMatchObject({ stateId: 'backlog-state' });
      expect(payload.variables.title).toContain('golden-path-lock:prod:test');
      return new Response(
        JSON.stringify({
          data: {
            issueCreate: {
              success: true,
              issue: {
                id: 'linear-1',
                identifier: 'JOV-1001',
                url: 'https://linear.app/jovie/issue/JOV-1001',
              },
            },
          },
        }),
        { status: 200 }
      );
    });

    const result = await createGoldenPathLinearIssue(
      {
        fingerprint: 'golden-path-lock:prod:test',
        prompt: 'Fix the failure',
        apiKey: 'linear-test-key',
      },
      fetchImpl
    );

    expect(result).toMatchObject({
      ok: true,
      action: 'created',
      identifier: 'JOV-1001',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('dedupes against the existing canonical issue instead of creating a clone (JOV-5966)', async () => {
    const existing = {
      id: 'linear-1',
      identifier: 'JOV-1001',
      url: 'https://linear.app/jovie/issue/JOV-1001',
      title: 'P0: golden path broken in prod (golden-path-lock:prod:test)',
      state: { id: 'todo-state', name: 'Todo', type: 'unstarted' },
    };
    const fetchImpl = vi.fn(async (_input, init) => {
      const payload = JSON.parse(String(init.body));
      if (payload.query.includes('FindIssueByFingerprint')) {
        return new Response(
          JSON.stringify({
            data: {
              team: { states: { nodes: [{ id: 'todo-state', name: 'Todo' }] } },
              issues: { nodes: [existing] },
            },
          })
        );
      }
      expect(payload.query).toContain('issueUpdate');
      return new Response(
        JSON.stringify({
          data: {
            issueUpdate: {
              success: true,
              issue: existing,
            },
          },
        })
      );
    });

    const result = await createGoldenPathLinearIssue(
      {
        fingerprint: 'golden-path-lock:prod:test',
        prompt: 'Fix the failure — recurring probe break',
        apiKey: 'linear-test-key',
      },
      fetchImpl
    );

    expect(result).toMatchObject({
      ok: true,
      action: 'updated',
      identifier: 'JOV-1001',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const updatePayload = JSON.parse(String(fetchImpl.mock.calls[1][1].body));
    expect(updatePayload.variables.input.description).toContain(
      'recurring probe break'
    );
  });

  it('blocks all downstream requests when autofix has no Linear credentials', async () => {
    const fetchImpl = vi.fn();
    const result = await executeAutofix({
      receipt: buildProdProbeReceipt({
        ok: false,
        checks: [{ id: 'homepage-cta', ok: false, reason: 'missing_cta' }],
      }),
      cursorApiKey: 'cursor-test-key',
      linearApiKey: '',
      githubToken: 'github-test-token',
      fetchImpl,
    });

    expect(result).toMatchObject({
      ok: false,
      action: 'fail_closed',
      stage: 'linear_intake',
      reason: 'missing_linear_api_key',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([401, 429, 500])(
    'blocks GitHub fallback and Cursor dispatch when Linear returns %i',
    async status => {
      const fetchImpl = vi.fn(
        async (_input, _init) => new Response('rejected', { status })
      );
      const result = await executeAutofix({
        receipt: buildProdProbeReceipt({
          ok: false,
          checks: [{ id: 'homepage-cta', ok: false, reason: 'missing_cta' }],
        }),
        cursorApiKey: 'cursor-test-key',
        linearApiKey: `linear-autofix-test-key-${status}`,
        githubToken: 'github-test-token',
        fetchImpl,
      });

      expect(result).toMatchObject({
        ok: false,
        action: 'fail_closed',
        stage: 'linear_intake',
        reason:
          status === 429 ? 'linear_rate_limited' : `linear_search_${status}`,
      });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(fetchImpl.mock.calls[0][0]).toBe('https://api.linear.app/graphql');
      expect(JSON.parse(fetchImpl.mock.calls[0][1].body).query).toContain(
        'query FindIssueByFingerprint'
      );
    }
  );

  it('fails closed on a Linear rate limit without another tracker write', async () => {
    const fetchImpl = vi.fn(
      async (_input, _init) => new Response('rate limited', { status: 429 })
    );

    const result = await createGoldenPathLinearIssue(
      {
        fingerprint: 'golden-path-lock:prod:test',
        prompt: 'Fix the failure',
        apiKey: 'linear-test-key',
      },
      fetchImpl
    );

    expect(result).toMatchObject({
      ok: false,
      reason: 'linear_rate_limited',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('golden-path autofix dedupe planner (JOV-6827)', () => {
  const fingerprint = 'golden-path-lock:prod:homepage-cta';

  it('dedups when an open PR carries the fingerprint marker', () => {
    const plan = planAutofix({
      cursorApiKey: 'key',
      fingerprint,
      openPrs: [
        {
          number: 19016,
          title: 'fix golden path',
          body: `repairs probe\n\n${AUTOFIX_PR_MARKER}: ${fingerprint}`,
        },
      ],
    });
    expect(plan).toMatchObject({
      action: 'dedup',
      reason: 'open_pr_owns_fingerprint',
      openPr: { number: 19016 },
    });
  });

  it('caps launches to one per fingerprint per 24h', () => {
    const plan = planAutofix({
      cursorApiKey: 'key',
      fingerprint,
      recentAttemptCount: 1,
    });
    expect(plan).toMatchObject({
      action: 'dedup',
      reason: 'launch_capped_24h',
    });
  });

  it('escalates instead of relaunching after repeated failed attempts', () => {
    const plan = planAutofix({
      cursorApiKey: 'key',
      fingerprint,
      priorAttemptCount: GOLDEN_PATH_AUTOFIX_MAX_ATTEMPTS,
    });
    expect(plan).toMatchObject({
      action: 'escalate',
      reason: 'max_attempts_exceeded',
      priorAttemptCount: GOLDEN_PATH_AUTOFIX_MAX_ATTEMPTS,
    });
    expect(plan.request).toBeUndefined();
  });

  it('matches PRs by fingerprint in body or title', () => {
    expect(
      findFingerprintPrs(
        [
          { number: 1, title: 'unrelated', body: 'nothing' },
          {
            number: 2,
            title: 'fix',
            body: `${AUTOFIX_PR_MARKER}: ${fingerprint}`,
          },
        ],
        fingerprint
      ).map(pr => pr.number)
    ).toEqual([2]);
  });
});

describe('golden-path autofix executor contract (JOV-6827)', () => {
  const fingerprint = 'golden-path-lock:prod:homepage-cta';
  const failedReceipt = buildProdProbeReceipt({
    ok: false,
    checks: [
      { id: 'homepage-cta', ok: false, reason: 'homepage name search missing' },
      { id: 'waitlist-after-auth', ok: true, reason: '401' },
    ],
  });

  function mockAutofixBackend(state) {
    const calls = { cursorLaunches: 0, prComments: [], linearComments: 0 };
    const fetchImpl = async (input, init = {}) => {
      const url = String(input);
      const payload =
        typeof init.body === 'string' ? JSON.parse(init.body) : {};
      if (url.includes('api.linear.app')) {
        const query = String(payload.query ?? '');
        if (query.includes('FindIssueByFingerprint')) {
          return new Response(
            JSON.stringify({
              data: {
                team: { states: { nodes: [{ id: 'todo', name: 'Todo' }] } },
                issues: {
                  nodes: [
                    {
                      id: 'linear-1',
                      identifier: 'JOV-7000',
                      url: 'https://linear.app/jovie/issue/JOV-7000',
                      title: `P0: golden path broken in prod (${fingerprint})`,
                      state: { id: 'todo', name: 'Todo', type: 'unstarted' },
                    },
                  ],
                },
              },
            })
          );
        }
        if (query.includes('ListLinearIssueComments')) {
          return new Response(
            JSON.stringify({
              data: {
                issue: {
                  comments: {
                    pageInfo: { hasNextPage: false },
                    nodes: state.linearComments.map((body, index) => ({
                      id: `c-${index}`,
                      body,
                      createdAt: new Date(state.now).toISOString(),
                    })),
                  },
                },
              },
            })
          );
        }
        if (query.includes('commentCreate')) {
          state.linearComments.push(String(payload.variables?.body ?? ''));
          calls.linearComments += 1;
          return new Response(
            JSON.stringify({
              data: {
                commentCreate: { success: true, comment: { id: 'cx' } },
              },
            })
          );
        }
        if (query.includes('issueUpdate')) {
          return new Response(
            JSON.stringify({
              data: {
                issueUpdate: {
                  success: true,
                  issue: { id: 'linear-1', identifier: 'JOV-7000', url: 'u' },
                },
              },
            })
          );
        }
        return new Response(`unexpected linear query: ${query}`, {
          status: 400,
        });
      }
      if (url.includes('api.github.com/search/issues')) {
        return new Response(JSON.stringify({ items: state.openPrs }));
      }
      if (url.includes('api.github.com/repos/') && url.endsWith('/comments')) {
        calls.prComments.push(String(payload.body ?? ''));
        return new Response(JSON.stringify({ id: 1 }), { status: 201 });
      }
      if (url.includes('api.cursor.com')) {
        if ((init.method ?? 'GET') === 'POST') {
          calls.cursorLaunches += 1;
          state.cursorAgents.push({
            id: `bc-${calls.cursorLaunches}`,
            createdAt: new Date(state.now).toISOString(),
            prompt: fingerprint,
          });
          return new Response(
            JSON.stringify({ id: `bc-${calls.cursorLaunches}` }),
            {
              status: 200,
            }
          );
        }
        return new Response(JSON.stringify({ agents: state.cursorAgents }));
      }
      return new Response(`unexpected url ${url}`, { status: 500 });
    };
    return { fetchImpl, calls };
  }

  it('launches exactly once across two consecutive failing probe runs', async () => {
    const state = {
      now: Date.now(),
      cursorAgents: [],
      openPrs: [],
      linearComments: [],
    };
    const { fetchImpl, calls } = mockAutofixBackend(state);
    const deps = {
      receipt: failedReceipt,
      cursorApiKey: 'key',
      linearApiKey: 'linear-key',
      githubToken: 'gh-token',
      fetchImpl,
      now: state.now,
    };

    const first = await executeAutofix(deps);
    expect(first.action).toBe('launch');
    expect(state.linearComments.join('\n')).toContain(
      `${AUTOFIX_LAUNCH_MARKER}:${fingerprint}`
    );

    // The launched agent opened a draft PR carrying the fingerprint marker.
    state.openPrs.push({
      number: 19016,
      title: 'fix golden path homepage',
      body: `autofix\n\n${AUTOFIX_PR_MARKER}: ${fingerprint}`,
      pull_request: {},
    });

    const second = await executeAutofix(deps);
    expect(second.action).toBe('dedup');
    expect(second.reason).toBe('open_pr_owns_fingerprint');
    expect(calls.cursorLaunches).toBe(1);
    expect(calls.prComments).toHaveLength(1);
    expect(calls.prComments[0]).toContain(fingerprint);
  });

  it('caps a second failure inside 24h even without a visible agent or PR', async () => {
    const state = {
      now: Date.now(),
      cursorAgents: [],
      openPrs: [],
      linearComments: [],
    };
    const { fetchImpl, calls } = mockAutofixBackend(state);
    const deps = {
      receipt: failedReceipt,
      cursorApiKey: 'key',
      linearApiKey: 'linear-key',
      githubToken: 'gh-token',
      fetchImpl,
      now: state.now,
    };

    expect((await executeAutofix(deps)).action).toBe('launch');
    // Next probe run sees no listed agent and no PR, but the durable launch
    // marker on the canonical issue still caps the launch.
    state.cursorAgents = [];
    const second = await executeAutofix(deps);
    expect(second.action).toBe('dedup');
    expect(second.reason).toBe('launch_capped_24h');
    expect(calls.cursorLaunches).toBe(1);
  });

  it('escalates to a Summer signal after the attempt ceiling instead of relaunching', async () => {
    const staleNow = Date.now();
    const state = {
      now: staleNow,
      cursorAgents: [],
      openPrs: [],
      linearComments: Array.from(
        { length: GOLDEN_PATH_AUTOFIX_MAX_ATTEMPTS },
        (_, index) =>
          `${AUTOFIX_LAUNCH_MARKER}:${fingerprint} agent=old-${index}`
      ),
    };
    const { fetchImpl, calls } = mockAutofixBackend(state);
    // Prior launches are older than 24h so the cap no longer applies; seed
    // stale timestamps by intercepting the comment-list response.
    const wrappedFetch = async (input, init = {}) => {
      const url = String(input);
      const payload =
        typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      if (
        url.includes('api.linear.app') &&
        String(payload.query ?? '').includes('ListLinearIssueComments')
      ) {
        return new Response(
          JSON.stringify({
            data: {
              issue: {
                comments: {
                  pageInfo: { hasNextPage: false },
                  nodes: state.linearComments.map((body, index) => ({
                    id: `c-${index}`,
                    body,
                    createdAt: new Date(
                      staleNow - 48 * 60 * 60 * 1000
                    ).toISOString(),
                  })),
                },
              },
            },
          })
        );
      }
      return fetchImpl(input, init);
    };

    const result = await executeAutofix({
      receipt: failedReceipt,
      cursorApiKey: 'key',
      linearApiKey: 'linear-key',
      githubToken: 'gh-token',
      fetchImpl: wrappedFetch,
      now: staleNow,
    });
    expect(result.action).toBe('escalate');
    expect(result.reason).toBe('max_attempts_exceeded');
    expect(calls.cursorLaunches).toBe(0);
    expect(calls.linearComments).toBeGreaterThan(0);
    expect(state.linearComments.join('\n')).toContain(
      `${AUTOFIX_ESCALATION_MARKER}:${fingerprint}`
    );
    expect(state.linearComments.join('\n')).toContain('Summer signal');
  });

  describe('fails closed when any dedupe read fails (JOV-17530)', () => {
    function failingBackend(fail) {
      const state = {
        now: Date.now(),
        cursorAgents: [],
        openPrs: [],
        linearComments: [],
      };
      const { fetchImpl, calls } = mockAutofixBackend(state);
      const wrapped = async (input, init = {}) => {
        const url = String(input);
        const method = init.method ?? 'GET';
        const query =
          typeof init.body === 'string'
            ? String(JSON.parse(init.body).query ?? '')
            : '';
        const override = fail({ url, method, query });
        return override ?? fetchImpl(input, init);
      };
      return { state, calls, fetchImpl: wrapped };
    }

    function run(fetchImpl, state, overrides = {}) {
      return executeAutofix({
        receipt: failedReceipt,
        cursorApiKey: 'key',
        linearApiKey: 'linear-key',
        githubToken: 'gh-token',
        fetchImpl,
        now: state.now,
        ...overrides,
      });
    }

    it.each([401, 429, 500])(
      'blocks the launch when the Cursor agent list returns %i',
      async status => {
        const { state, calls, fetchImpl } = failingBackend(({ url, method }) =>
          url.includes('api.cursor.com') && method === 'GET'
            ? new Response('down', { status })
            : null
        );
        const result = await run(fetchImpl, state);
        expect(result).toMatchObject({
          ok: false,
          action: 'fail_closed',
          stage: 'cursor_list',
          reason: `cursor_list_${status}`,
        });
        expect(calls.cursorLaunches).toBe(0);
      }
    );

    it('blocks the launch when the Cursor agent list body is not a list', async () => {
      const { state, calls, fetchImpl } = failingBackend(({ url, method }) =>
        url.includes('api.cursor.com') && method === 'GET'
          ? new Response(JSON.stringify({ error: 'shape changed' }))
          : null
      );
      const result = await run(fetchImpl, state);
      expect(result).toMatchObject({
        action: 'fail_closed',
        stage: 'cursor_list',
        reason: 'cursor_list_malformed',
      });
      expect(calls.cursorLaunches).toBe(0);
    });

    it('pages the Cursor agent list and dedups on an agent past the first page', async () => {
      const { state, calls, fetchImpl } = failingBackend(({ url, method }) => {
        if (!url.includes('api.cursor.com') || method !== 'GET') return null;
        const cursor = new URL(url).searchParams.get('cursor');
        return cursor === 'page-2'
          ? new Response(
              JSON.stringify({
                agents: [
                  { id: 'bc-old', status: 'RUNNING', prompt: fingerprint },
                ],
              })
            )
          : new Response(
              JSON.stringify({
                agents: [{ id: 'bc-other', prompt: 'unrelated' }],
                nextCursor: 'page-2',
              })
            );
      });
      const result = await run(fetchImpl, state);
      expect(result.action).toBe('dedup');
      expect(calls.cursorLaunches).toBe(0);
    });

    it('blocks the launch when the Cursor agent list never finishes paging', async () => {
      let page = 0;
      const { state, calls, fetchImpl } = failingBackend(({ url, method }) => {
        if (!url.includes('api.cursor.com') || method !== 'GET') return null;
        page += 1;
        return new Response(
          JSON.stringify({ agents: [], nextCursor: `page-${page + 1}` })
        );
      });
      const result = await run(fetchImpl, state);
      expect(result).toMatchObject({
        action: 'fail_closed',
        stage: 'cursor_list',
        reason: 'cursor_list_incomplete',
      });
      expect(page).toBe(GOLDEN_PATH_CURSOR_LIST_MAX_PAGES);
      expect(calls.cursorLaunches).toBe(0);
    });

    it('blocks the launch when the GitHub PR search fails', async () => {
      const { state, calls, fetchImpl } = failingBackend(({ url }) =>
        url.includes('api.github.com/search/issues')
          ? new Response('rate limited', { status: 403 })
          : null
      );
      const result = await run(fetchImpl, state);
      expect(result).toMatchObject({
        action: 'fail_closed',
        stage: 'github_pr_search',
        reason: 'github_pr_search_403',
      });
      expect(calls.cursorLaunches).toBe(0);
    });

    it('blocks the launch when no GitHub token can run the PR search', async () => {
      const { state, calls, fetchImpl } = failingBackend(() => null);
      const result = await run(fetchImpl, state, { githubToken: '' });
      expect(result).toMatchObject({
        action: 'fail_closed',
        stage: 'github_pr_search',
        reason: 'missing_github_token',
      });
      expect(calls.cursorLaunches).toBe(0);
    });

    it('blocks the launch when the Linear launch markers cannot be read', async () => {
      const { state, calls, fetchImpl } = failingBackend(({ query }) =>
        query.includes('ListLinearIssueComments')
          ? new Response('down', { status: 500 })
          : null
      );
      const result = await run(fetchImpl, state);
      expect(result).toMatchObject({
        action: 'fail_closed',
        stage: 'linear_launch_markers',
      });
      expect(calls.cursorLaunches).toBe(0);
    });
  });
});

describe('golden-path autofix dedupe (JOV-6832)', () => {
  const FINGERPRINT = 'golden-path-lock:prod:homepage-cta';
  const CHECKS = [{ id: 'homepage-cta', ok: false, reason: 'no name search' }];

  it('derives a stable branch per fingerprint and launches on it', () => {
    expect(autofixBranchPrefix(FINGERPRINT)).toBe(
      'cursor/golden-path-homepage-cta'
    );
    const plan = planAutofix({
      cursorApiKey: 'key',
      fingerprint: FINGERPRINT,
      checks: CHECKS,
      now: 36,
    });
    expect(plan.request.target.branchName).toBe(
      'cursor/golden-path-homepage-cta-10'
    );
    expect(plan.request.prompt.text).toContain('pnpm screen-registration-gate');
  });

  it('dedups on an open PR before any agent lookup', () => {
    const plan = planAutofix({
      cursorApiKey: 'key',
      openPrNumber: 19073,
      fingerprint: FINGERPRINT,
      checks: CHECKS,
    });
    expect(plan).toMatchObject({
      action: 'dedup',
      reason: 'open_pr_owns_fingerprint',
      openPrNumber: 19073,
    });
  });

  it('finds the open Cursor fix PR by branch, fingerprint, or JOV-5085', () => {
    const prs = [
      { number: 1, headRefName: 'feature/x', title: 'JOV-5085 docs', body: '' },
      {
        number: 2,
        headRefName: 'cursor/other',
        title: 'fix(home)',
        body: `Fingerprint: \`${FINGERPRINT}\``,
      },
    ];
    expect(findOpenAutofixPr(prs, FINGERPRINT)).toBe(2);
    expect(
      findOpenAutofixPr(
        [
          {
            number: 3,
            headRefName: 'cursor/golden-path-homepage-cta-abc',
            title: '',
            body: '',
          },
        ],
        FINGERPRINT
      )
    ).toBe(3);
    expect(findOpenAutofixPr([prs[0]], FINGERPRINT)).toBeNull();
  });

  it('counts only active agents, matched by prompt or branch', () => {
    const agents = [
      {
        id: 'running',
        status: 'RUNNING',
        target: { branchName: 'cursor/golden-path-homepage-cta-1' },
      },
      {
        id: 'done',
        status: 'FINISHED',
        target: { branchName: 'cursor/golden-path-homepage-cta-0' },
      },
      {
        id: 'other',
        status: 'RUNNING',
        target: { branchName: 'cursor/unrelated' },
      },
    ];
    expect(findOwnedAgents(agents, FINGERPRINT)).toEqual(['running']);
    // Full record lookup matches branch-only Cursor list entries (so 24h launch
    // accounting sees both RUNNING and FINISHED runs) while findOwnedAgents
    // excludes FINISHED runs so stale finished agents never block escalation.
    expect(findOwnedAgentRecords(agents, FINGERPRINT).map(a => a.id)).toEqual([
      'running',
      'done',
    ]);
  });

  it('binds Cursor dispatch to a stable boundary phase and stops when that boundary is held', () => {
    const directory = mkdtempSync(join(tmpdir(), 'golden-path-boundary-'));
    const receiptPath = join(directory, 'receipt.json');
    const requests = join(directory, 'execution-requests.jsonl');
    writeFileSync(
      receiptPath,
      `${JSON.stringify(buildProdProbeReceipt({ ok: false, checks: CHECKS }))}\n`
    );
    writeFileSync(join(directory, 'gh'), '#!/bin/sh\nprintf "[]\\n"\n');
    writeFileSync(
      join(directory, 'python3'),
      [
        `#!${process.execPath}`,
        "const fs = require('node:fs');",
        'const request = JSON.parse(fs.readFileSync(0, "utf8"));',
        `fs.appendFileSync(${JSON.stringify(requests)}, JSON.stringify(request) + "\\n");`,
        'if (request.command === "identity") console.log(JSON.stringify({ identityDigest: "fixture", workKey: "fixture", executionGeneration: "fixture" }));',
        'else if (request.command === "claim") console.log(JSON.stringify({ admitted: true, fencingToken: "fixture-fence" }));',
        'else { console.log(JSON.stringify({ error: "fixture-boundary-held" })); process.exitCode = 2; }',
      ].join('\n')
    );
    chmodSync(join(directory, 'gh'), 0o755);
    chmodSync(join(directory, 'python3'), 0o755);
    try {
      const result = spawnSync(
        process.execPath,
        [
          resolve(REPO_ROOT, 'scripts/golden-path-lock.mjs'),
          'autofix',
          '--receipt',
          receiptPath,
        ],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: `${directory}:${process.env.PATH}`,
            CURSOR_API_KEY: 'fixture-no-network',
            LINEAR_API_KEY: '',
            GH_REPO: 'Fixture/Repo',
            GITHUB_SHA: 'a'.repeat(40),
          },
        }
      );
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('fixture-boundary-held');
      const calls = readFileSync(requests, 'utf8')
        .trim()
        .split('\n')
        .map(line => JSON.parse(line));
      expect(calls.map(call => call.command)).toEqual([
        'identity',
        'claim',
        'boundary',
      ]);
      expect(calls[1].owner.model).toBeNull();
      expect(calls[2]).toMatchObject({
        boundary_id: 'cursor-autofix',
        fence: 'fixture-fence',
        reservation: { spend: 1, mutations: 2 },
      });
      expect(result.stderr).not.toContain('Launched Cursor-direct');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('existing open PR: launches nothing and skips intake', () => {
    const directory = mkdtempSync(join(tmpdir(), 'golden-path-dedupe-'));
    const receiptPath = join(directory, 'receipt.json');
    const calls = join(directory, 'gh-calls.log');
    writeFileSync(
      receiptPath,
      `${JSON.stringify(buildProdProbeReceipt({ ok: false, checks: CHECKS }))}\n`
    );
    const fakeGh = join(directory, 'gh');
    writeFileSync(
      fakeGh,
      [
        '#!/bin/sh',
        `echo "$*" >> '${calls}'`,
        'case "$1 $2" in',
        `  "pr list") echo '[{"number":19073,"headRefName":"cursor/golden-path-production-regression-cd2b","title":"fix(home): restore name search (JOV-5085)","body":""}]' ;;`,
        'esac',
      ].join('\n')
    );
    chmodSync(fakeGh, 0o755);
    try {
      const result = spawnSync(
        process.execPath,
        [
          resolve(REPO_ROOT, 'scripts/golden-path-lock.mjs'),
          'autofix',
          '--receipt',
          receiptPath,
        ],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: `${directory}:${process.env.PATH}`,
            CURSOR_API_KEY: 'fake-key-no-network',
            LINEAR_API_KEY: '',
          },
        }
      );
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('open autofix PR #19073 owns');
      expect(result.stderr).not.toContain('Launched Cursor-direct');
      expect(result.stderr).not.toContain('Linear intake');
      expect(readFileSync(calls, 'utf8').trim()).toMatch(/^pr list /);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

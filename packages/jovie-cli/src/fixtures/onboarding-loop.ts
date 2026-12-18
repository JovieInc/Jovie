import { isDeepStrictEqual } from 'node:util';
import { runCli } from '../cli.js';
import { COMMANDS } from '../commands.js';
import { handleMcpMessage } from '../mcp.js';

export const steps = [
  'outreach',
  'claim-landing',
  'start',
  'qualify-chat',
  'profile-reveal',
  'claim-decision',
  'upgrade',
  'hosted-test-checkout',
  'paid-value',
  'first-use',
] as const;

const baseUrl = 'https://onboarding.invalid';
const claim = `${baseUrl}/claim/demo`;
const checkout = `${baseUrl}/claim/start`;
const ref = {
  draft_id: '912ce610-4974-493d-b440-b55dc853f38f',
  draft_token: 'synthetic-only',
};

type Args = Record<string, string>;
type Call = { via: 'cli' | 'mcp' | 'artist'; name: string; args?: Args };

function scenario() {
  return [
    ['invite', {}, { url: claim }, 'outreach'],
    ['open', { url: claim }, { handle: 'loopartist' }, 'claim-landing'],
    ['claim_handle', { handle: 'loopartist' }, { status: 'reserved' }, 'start'],
    [
      'answer_onboarding_question',
      {
        question: 'lastGrowthAttempt',
        answer: 'Played a show and gained 20 fans',
      },
      { status: 'recorded' },
    ],
    [
      'answer_onboarding_question',
      { question: 'promoSpend', answer: '50_plus' },
      { status: 'recorded' },
    ],
    ['get_qualification', {}, { status: 'qualified' }, 'qualify-chat'],
    ['build_profile', {}, { status: 'draft_ready' }, 'profile-reveal'],
    ['publish_profile', {}, { status: 'claim_required', claim_url: claim }],
    ['confirm', { url: claim }, { published: true }, 'claim-decision'],
    ['start_upgrade', {}, { status: 'ok', checkout_url: checkout }, 'upgrade'],
    [
      'checkout',
      { url: checkout },
      { payment: 'test_succeeded' },
      'hosted-test-checkout',
    ],
    ['entitlement', {}, { plan: 'pro' }, 'paid-value'],
    [
      'share_profile',
      { username: 'loopartist' },
      { status: 'ok', profile_url: `${baseUrl}/loopartist` },
      'first-use',
    ],
  ] as const;
}

async function dispatch(
  call: Call,
  expected: ReturnType<typeof scenario>[number]
) {
  const [name, args, result] = expected;
  if (['invite', 'open', 'confirm', 'checkout', 'entitlement'].includes(name)) {
    return call.via === 'artist' && isDeepStrictEqual(call.args ?? {}, args);
  }
  const command = COMMANDS.find(entry => entry.tool === name);
  if (!command) return false;
  if (call.via !== 'cli' && call.via !== 'mcp') return false;
  const draft = name !== 'share_profile';
  const flags: Args = draft
    ? { 'draft-id': ref.draft_id, 'draft-token': ref.draft_token }
    : {};
  const input = { ...call.args, ...flags };
  if (
    Object.values(input).some(
      value => typeof value !== 'string' || value.startsWith('-')
    )
  )
    return false;
  let observed = false;
  const options = {
    baseUrl,
    version: 'mock',
    workerToken: '',
    fetchImpl: async (url: string | URL, init?: RequestInit) => {
      const rpc = JSON.parse(String(init?.body));
      observed =
        String(url) === `${baseUrl}/api/mcp` &&
        init?.method === 'POST' &&
        rpc.method === 'tools/call' &&
        isDeepStrictEqual(rpc.params, {
          name,
          arguments: draft ? { ...ref, ...args } : args,
        });
      return Response.json({
        jsonrpc: '2.0',
        id: rpc.id,
        result: {
          structuredContent: observed
            ? result
            : { status: 'error', code: 'INVALID_INPUT' },
        },
      });
    },
  };
  if (call.via === 'mcp') {
    const response = await handleMcpMessage(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: input },
      },
      options
    );
    const reply = response?.result as
      | { structuredContent?: unknown; isError?: boolean }
      | undefined;
    return (
      observed &&
      !reply?.isError &&
      isDeepStrictEqual(reply?.structuredContent, result)
    );
  }
  const argv: string[] = [...command.path];
  if (command.arg) {
    argv.push(input[command.arg.name] ?? '');
    delete input[command.arg.name];
  }
  for (const [key, value] of Object.entries(input)) {
    if (!command.flags?.some(flag => flag.name === key)) return false;
    argv.push(`--${key}`, value);
  }
  let stdout = '';
  const code = await runCli([...argv, '--base-url', baseUrl, '--json'], {
    ...options,
    stdout: {
      write: chunk => {
        stdout += chunk;
      },
    },
    stderr: { write: () => undefined },
  });
  return (
    observed && code === 0 && isDeepStrictEqual(JSON.parse(stdout), result)
  );
}

export async function runLoop(
  lines: AsyncIterable<string>,
  emit: (reply: unknown) => void,
  now: () => number
) {
  const started = now();
  const actions = scenario();
  let cursor = 0;
  let completed = 0;
  let errors = 0;
  let retries = 0;
  let calls = 0;
  let retry = false;
  let activationMs: number | null = null;
  for await (const line of lines) {
    const expected = actions[cursor];
    if (!expected) break;
    if (retry) retries++;
    calls++;
    let ok = false;
    try {
      const call: Call = JSON.parse(line);
      ok = call.name === expected[0] && (await dispatch(call, expected));
    } catch {
      ok = false;
    }
    retry = !ok;
    if (ok) {
      cursor++;
      if (expected[3] && expected[3] === steps[completed]) completed++;
      if (expected[3] === 'first-use') activationMs = now() - started;
      emit(expected[2]);
    } else {
      errors++;
      emit({
        error: 'Invalid action, order or arguments',
        step: steps[completed],
      });
    }
    if (cursor === actions.length || calls >= 24) break;
  }
  return {
    schema: 'jovie.onboarding-mock/v1',
    completed,
    total: steps.length,
    activationMs,
    calls,
    errors,
    retries,
    costUsd: 0,
  };
}

type Receipt = Awaited<ReturnType<typeof runLoop>>;

function windowScore(runs: Receipt[]) {
  if (runs.length !== 20) throw new Error('Expected 20 consecutive trials');
  const times: number[] = [];
  for (const run of runs) {
    if (
      run.schema !== 'jovie.onboarding-mock/v1' ||
      run.total !== steps.length ||
      !Number.isInteger(run.completed) ||
      run.completed < 0 ||
      run.completed > run.total ||
      run.costUsd !== 0 ||
      (run.completed === run.total
        ? run.activationMs === null ||
          !Number.isFinite(run.activationMs) ||
          run.activationMs < 0
        : run.activationMs !== null)
    )
      throw new Error('Invalid or metered mock receipt; stop the loop');
    if (run.activationMs !== null) times.push(run.activationMs);
  }
  times.sort((a, b) => a - b);
  return {
    successes: times.length,
    targetMet: times.length >= 19,
    p50Ms: times[Math.ceil(times.length / 2) - 1] ?? null,
  };
}

export function compareWindows(baseline: Receipt[], candidate: Receipt[]) {
  const before = windowScore(baseline);
  const after = windowScore(candidate);
  const slower =
    before.p50Ms !== null &&
    (after.p50Ms === null || after.p50Ms > before.p50Ms);
  return {
    before,
    after,
    regression: after.successes < before.successes || slower,
  };
}

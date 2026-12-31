// api-budget: capy-api 8/hr - one models list, one create, up to four status
// polls and two message pages per frontier hop
/**
 * Answer-only frontier hop through Capy on GPT models routed via ChatGPT
 * subscription seats. Opus is secondary only when the Capy catalog shows a
 * subscription seat. Never uses chatgpt-codex-connector. Never prints keys.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const FORBIDDEN_FRONTIER_VIA = 'chatgpt-codex-connector';
export const CAPY_KEY_ENV = 'CAPY_API_KEY';
export const ANSWER_ONLY_PREFIX =
  'Answer only. Do not write, edit, or propose code. Do not open a pull request. Do not check out a repository. Reply with the answer in plain text.';

/**
 * @param {string} [root]
 */
export function loadCapacityFamilies(root = process.cwd()) {
  const capacity = JSON.parse(
    readFileSync(resolve(root, 'ops/registry/capacity.json'), 'utf8')
  );
  return capacity.modelFamilies?.families ?? {};
}

/**
 * @param {Record<string, { latest?: string, gatewayPrefix?: string }>} families
 * @param {string} family
 */
export function capyModelId(families, family) {
  const entry = families[family];
  if (!entry?.latest || !entry.gatewayPrefix) return null;
  return `${entry.gatewayPrefix}${entry.latest}`;
}

/**
 * @param {{ route?: string, billing?: string } | undefined} model
 */
export function isIncludedSeat(model) {
  if (!model) return false;
  const route = String(model.route ?? '');
  const billing = String(model.billing ?? '');
  if (/credit|metered|payg|capy.?credit/i.test(billing)) return false;
  return route === 'member_seat' || /subscription|included|seat/i.test(billing);
}

/**
 * Exact gaps that stop a live Capy trigger on this machine.
 *
 * @param {{
 *   env?: NodeJS.ProcessEnv,
 *   githubLogin?: string | null,
 * }} [input]
 */
export function capyTriggerGaps(input = {}) {
  const env = input.env ?? process.env;
  const gaps = [];
  if (!env[CAPY_KEY_ENV]) {
    gaps.push(
      'CAPY_API_KEY is unset; Capy Settings → API key is required to create an answer-only thread'
    );
  }
  gaps.push(
    'Capy GET /api/v1/models returns 401 without Authorization Bearer from that key'
  );
  if (input.githubLogin && input.githubLogin !== 'itstimwhite') {
    gaps.push(
      `GitHub actor is ${input.githubLogin}, not itstimwhite, so this run cannot post @capy review as Tim`
    );
  } else if (!input.githubLogin) {
    gaps.push(
      'GitHub actor is not itstimwhite; @capy review from Tim is unavailable on this run'
    );
  }
  gaps.push(
    '@capy review is a pull-request review trigger, not an answer-only Q&A hop'
  );
  gaps.push(
    'chatgpt-codex-connector is forbidden for this hop and is not a substitute trigger'
  );
  return gaps;
}

/**
 * @param {string} question
 * @param {string} domain
 * @param {Record<string, unknown>} context
 */
export function answerOnlyPrompt(question, domain, context) {
  const extra =
    typeof context.promptContext === 'string' ? context.promptContext : '';
  return [
    ANSWER_ONLY_PREFIX,
    `Domain: ${domain}`,
    `Question: ${question}`,
    extra ? `Context: ${extra}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * @param {string} via
 */
export function isForbiddenVia(via) {
  return String(via ?? '')
    .toLowerCase()
    .includes(FORBIDDEN_FRONTIER_VIA);
}

/**
 * @param {Array<{ id?: string, route?: string, billing?: string }>} items
 * @param {string} modelId
 */
function catalogModel(items, modelId) {
  return items.find(item => item.id === modelId);
}

/**
 * @param {{
 *   listModels: () => Promise<{ items?: Array<{ id?: string, route?: string, billing?: string }> }>,
 *   ask: (input: { model: string, message: string, requestId: string }) => Promise<{ answer?: string | null, threadId?: string | null }>,
 * }} client
 * @param {{
 *   question: string,
 *   domain: string,
 *   context?: Record<string, unknown>,
 *   frontier: Record<string, unknown>,
 *   root?: string,
 *   requestId: string,
 * }} input
 */
export async function runCapyFrontierHop(client, input) {
  const context = input.context ?? {};
  if (isForbiddenVia(String(context.via ?? ''))) {
    return {
      outcome: 'forbidden-via',
      answer: null,
      model: null,
      missing: [`${FORBIDDEN_FRONTIER_VIA} is forbidden for the frontier hop`],
    };
  }

  const families = loadCapacityFamilies(input.root);
  const primaryFamily = String(input.frontier.primaryFamily ?? '');
  const secondaryFamily = String(input.frontier.secondaryFamily ?? '');
  const primaryId = capyModelId(families, primaryFamily);
  const secondaryId = capyModelId(families, secondaryFamily);
  if (!primaryId) {
    return {
      outcome: 'unanswered',
      answer: null,
      model: primaryFamily || null,
      missing: [`capacity family ${primaryFamily} has no latest Capy id`],
    };
  }

  const catalog = await client.listModels();
  const items = catalog.items ?? [];
  const prompt = answerOnlyPrompt(input.question, input.domain, context);

  const primary = await client.ask({
    model: primaryId,
    message: prompt,
    requestId: `${input.requestId}-gpt`,
  });
  if (primary.answer) {
    return {
      outcome: 'answered',
      answer: primary.answer,
      model: primaryFamily,
      threadId: primary.threadId ?? null,
      missing: [],
    };
  }

  const opus = catalogModel(items, secondaryId ?? '');
  if (secondaryId && isIncludedSeat(opus)) {
    const secondary = await client.ask({
      model: secondaryId,
      message: prompt,
      requestId: `${input.requestId}-opus`,
    });
    if (secondary.answer) {
      return {
        outcome: 'answered',
        answer: secondary.answer,
        model: secondaryFamily,
        threadId: secondary.threadId ?? null,
        missing: [],
      };
    }
  }

  return {
    outcome: 'unanswered',
    answer: null,
    model: primaryFamily,
    missing: secondaryId
      ? [
          isIncludedSeat(opus)
            ? 'Capy GPT and included Opus seats returned no answer'
            : 'Opus is not reachable on a Capy subscription seat without new spend',
        ]
      : ['Capy GPT hop returned no answer'],
  };
}

/**
 * Live Capy client. Reads CAPY_API_KEY at call time and never logs it.
 *
 * @param {{
 *   env?: NodeJS.ProcessEnv,
 *   fetchImpl?: typeof fetch,
 *   pollMs?: number,
 *   maxPolls?: number,
 *   sleep?: (ms: number) => Promise<void>,
 * }} [options]
 */
export async function createLiveCapyClient(options = {}) {
  const env = options.env ?? process.env;
  const key = env[CAPY_KEY_ENV];
  if (!key) return null;

  const { createApiClient } = await import(
    '../../packages/api-client/client.ts'
  );
  const { providerSpec } = await import(
    '../../packages/api-client/contract.ts'
  );
  const { hashCredential } = await import('../../packages/api-client/store.ts');
  const spec = providerSpec('capy');
  const host = spec.hosts[0];
  const prefix = spec.pathPrefix ?? '/api/v1/';
  const client = createApiClient({
    provider: 'capy',
    credential: hashCredential('capy', key),
    authorize: headers => {
      headers.set('authorization', `Bearer ${key}`);
    },
    ...(options.fetchImpl ? { fetch: options.fetchImpl } : {}),
  });

  const sleep =
    options.sleep ??
    (ms => new Promise(resolveSleep => setTimeout(resolveSleep, ms)));
  const pollMs = options.pollMs ?? 1500;
  const maxPolls = options.maxPolls ?? 20;

  /**
   * @param {string} path
   * @param {{ method?: string, body?: object, write?: boolean }} [init]
   */
  async function call(path, init = {}) {
    const response = await client.request({
      url: `https://${host}${prefix}${path.replace(/^\//, '')}`,
      method: init.method ?? 'GET',
      body: init.body,
      write: Boolean(init.write),
      idempotent: !init.write,
      priority: 'default',
      timeoutMs: 20_000,
    });
    return response.json();
  }

  return {
    async listModels() {
      return /** @type {{ items?: Array<{ id?: string, route?: string, billing?: string }> }} */ (
        await call('models')
      );
    },
    /**
     * @param {{ model: string, message: string, requestId: string }} input
     */
    async ask(input) {
      const created = /** @type {{ id?: string, status?: string }} */ (
        await call('threads', {
          method: 'POST',
          write: true,
          body: {
            requestId: input.requestId.slice(0, 191),
            title: 'approval-escalation frontier hop',
            message: input.message,
            model: input.model,
            machineSize: 'small',
          },
        })
      );
      const threadId = created.id;
      if (!threadId) return { answer: null, threadId: null };
      let status = created.status ?? 'working';
      for (let i = 0; i < maxPolls && status === 'working'; i += 1) {
        await sleep(pollMs);
        const thread = /** @type {{ status?: string }} */ (
          await call(`threads/${encodeURIComponent(threadId)}`)
        );
        status = thread.status ?? status;
      }
      if (status === 'failed' || status === 'archived') {
        return { answer: null, threadId };
      }
      const page =
        /** @type {{ items?: Array<{ source?: string, text?: string }> }} */ (
          await call(
            `threads/${encodeURIComponent(threadId)}/messages?limit=50`
          )
        );
      const answers = (page.items ?? [])
        .filter(item => item.source === 'assistant' && item.text)
        .map(item => String(item.text).trim())
        .filter(Boolean);
      return { answer: answers.at(-1) ?? null, threadId };
    },
  };
}

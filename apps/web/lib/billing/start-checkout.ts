export const checkoutReasons = [
  'timeout',
  'network',
  'server_error',
  'bad_answer',
  'slow_redirect',
  'recovered',
] as const;
type Reason = (typeof checkoutReasons)[number];
type Report = { reason: Reason; attemptId: string; elapsedMs: number };
type Answer = { url: string; sessionId?: string; alreadySubscribed?: boolean };
export const checkoutFailure =
  "Checkout didn't open. You haven't been charged. Try again.";
export class CheckoutError extends Error {
  constructor(
    readonly status: number,
    code?: unknown
  ) {
    super(
      code === 'checkout_slow'
        ? 'Checkout is taking too long. Please try again.'
        : checkoutFailure
    );
  }
}

function sendReport(report: Report) {
  const path = '/api/stripe/checkout/client-failure';
  const body = JSON.stringify(report);
  try {
    if (
      navigator.sendBeacon?.(
        path,
        new Blob([body], { type: 'application/json' })
      )
    )
      return;
  } catch {
    /* Beacon can be unavailable in private browsing. */
  }
  void fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
  }).catch(() => {});
}

function validAnswer(value: unknown, origin: string): value is Answer {
  if (
    !value ||
    typeof value !== 'object' ||
    !('url' in value) ||
    typeof value.url !== 'string'
  )
    return false;
  try {
    const url = new URL(value.url);
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      (url.origin === origin ||
        url.host === 'checkout.stripe.com' ||
        url.host === 'billing.stripe.com')
    );
  } catch {
    return false;
  }
}

export function startCheckout(
  input: object,
  {
    request = fetch,
    now = Date.now,
    schedule = globalThis.setTimeout,
    cancel = globalThis.clearTimeout,
    origin = globalThis.location.origin,
    report = sendReport,
    attemptId = crypto.randomUUID(),
  } = {}
): Promise<Answer & { slowRedirect: () => void }> {
  const started = now();
  const body = JSON.stringify({ ...input, attemptId });
  let reported = false;
  function record(reason: Reason) {
    if (reported) return;
    reported = true;
    try {
      report({ reason, attemptId, elapsedMs: Math.max(0, now() - started) });
    } catch {
      /* Best effort. */
    }
  }
  return new Promise((resolve, reject) => {
    const controllers: AbortController[] = [];
    let settled = false;
    let pending = 0;
    const hedge = schedule(run, 4000);
    const deadline = schedule(() => fail('timeout'), 16000);
    function finish(winner?: AbortController) {
      settled = true;
      cancel(hedge);
      cancel(deadline);
      for (const controller of controllers)
        if (controller !== winner) controller.abort();
    }
    function fail(reason: Reason, status = 0, code?: unknown) {
      if (settled) return;
      finish();
      record(reason);
      reject(new CheckoutError(status, code));
    }
    function missed(reason: Reason, status = 0, code?: unknown) {
      if (settled) return;
      pending--;
      if (
        controllers.length === 1 &&
        (reason === 'network' || [502, 503, 504].includes(status))
      ) {
        void run();
      } else if (!pending) fail(reason, status, code);
    }
    async function run() {
      if (settled || controllers.length === 2) return;
      const controller = new AbortController();
      controllers.push(controller);
      pending++;
      try {
        const response = await request('/api/stripe/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: controller.signal,
        });
        if (settled) return;
        const status = response.status;
        if (!response.ok) {
          if ([400, 401, 403, 409].includes(status)) cancel(hedge);
          if (status === 401) return fail('server_error', status);
          if ([502, 503, 504].includes(status) && controllers.length === 1)
            return missed('server_error', status);
          const problem =
            status === 503 ? await response.json().catch(() => null) : null;
          return missed('server_error', status, problem?.code);
        }
        const data: unknown = await response.json().catch(() => null);
        if (settled) return;
        if (!validAnswer(data, origin)) return missed('bad_answer');
        finish(controller);
        if (controllers.length === 2) record('recovered');
        resolve({ ...data, slowRedirect: () => record('slow_redirect') });
      } catch {
        missed('network');
      }
    }
    void run();
  });
}

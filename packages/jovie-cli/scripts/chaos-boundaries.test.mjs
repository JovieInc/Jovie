import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const choiceBody = JSON.stringify({
  status: 'needs_choice',
  candidates: [
    {
      name: 'Track',
      artist: 'Artist',
      url: 'https://www.deezer.com/track/123',
    },
  ],
});

function makeJsonFailureCheck({ run, contract, check, STACK_FRAME, ESCAPE }) {
  return async function expectJsonFailure(args, code, fields, options = {}) {
    const result = await run([...args, '--json'], options);
    const failures = contract(result);
    check(
      failures,
      result.code === code,
      `exit ${result.code}, expected ${code}`
    );
    check(failures, result.stderr === '', 'JSON failure wrote to stderr');
    try {
      const parsed = JSON.parse(result.stdout);
      check(
        failures,
        Object.keys(parsed).join() === 'error',
        'expected one error envelope'
      );
      check(
        failures,
        typeof parsed.error?.message === 'string' &&
          !/[\u0000-\u001f\u007f-\u009f]/.test(parsed.error.message) &&
          !STACK_FRAME.test(parsed.error.message) &&
          !STACK_FRAME.test(parsed.error.responseBody ?? '') &&
          !ESCAPE.test(parsed.error.responseBody ?? ''),
        'error envelope contains a stack trace or terminal controls'
      );
      for (const [key, value] of Object.entries(fields)) {
        check(
          failures,
          parsed.error?.[key] === value,
          `unexpected error.${key}`
        );
      }
      return { failures, error: parsed.error };
    } catch {
      return { failures: [...failures, 'stdout is not a JSON error envelope'] };
    }
  };
}

export async function runBoundaryScenarios({
  base,
  check,
  contract,
  patterns: [STACK_FRAME, ESCAPE],
  json,
  requestCount,
  run,
  scenario,
  setHandler,
}) {
  const expectJsonFailure = makeJsonFailureCheck({
    run,
    contract,
    check,
    STACK_FRAME,
    ESCAPE,
  });
  await scenario('json-exit-contract', async () => {
    const failures = [];
    for (const [args, exit, code] of [
      [['artist', 'get', 'bad/name'], 2, 'INVALID_INPUT'],
      [['artist', 'get', 'demo', '--bad\u001b[31m'], 2, 'USAGE_ERROR'],
      [['mcp'], 2, 'USAGE_ERROR'],
      [['fleet', 'status'], 3, 'INVALID_INPUT'],
    ]) {
      failures.push(
        ...(await expectJsonFailure(args, exit, { code })).failures
      );
    }
    const links = [
      'RATE_LIMITED',
      'UNSUPPORTED_INPUT',
      'NOT_FOUND',
      'FEATURE_DISABLED',
      'BUDGET_EXHAUSTED',
      'LIMIT_REACHED',
      'UPSTREAM_FAILURE',
    ];
    for (const [index, apiCode] of links.entries()) {
      setHandler(json(JSON.stringify({ status: 'error', code: apiCode })));
      const result = await expectJsonFailure(
        ['link', 'USRC17607839', '--base-url', base],
        10 + index,
        { code: 'REQUEST_FAILED', apiCode }
      );
      failures.push(...result.failures);
    }
    for (const candidates of [[], [{ name: 'Track' }]]) {
      setHandler(json(JSON.stringify({ status: 'needs_choice', candidates })));
      const invalid = await expectJsonFailure(
        ['link', 'Track', '--base-url', base],
        1,
        { apiCode: 'INVALID_RESPONSE' }
      );
      failures.push(...invalid.failures);
    }
    setHandler(json(choiceBody));
    const choice = await run(['link', 'Track', '--base-url', base, '--json']);
    failures.push(...contract(choice));
    check(
      failures,
      choice.code === 3 && choice.stderr === '',
      'ambiguous link did not exit 3 with clean JSON'
    );
    check(
      failures,
      JSON.parse(choice.stdout).status === 'needs_choice',
      'missing choice result'
    );
    return failures;
  });

  await scenario('invalid-proxy-fails-closed', async () => {
    const failures = [];
    for (const [key, value] of [
      ['HTTP_PROXY', 'socks5://127.0.0.1:9'],
      ['https_proxy', 'http://user:chaos-proxy-password@[invalid'],
      ['HTTPS_PROXY', 'http://127.0.0.1:0'],
    ]) {
      const result = await expectJsonFailure(
        ['api', 'openapi', '--base-url', base],
        2,
        { code: 'INVALID_INPUT' },
        { env: { [key]: value } }
      );
      failures.push(...result.failures);
      check(
        failures,
        !result.error?.message.includes('chaos-proxy-password'),
        'leaked proxy credentials'
      );
    }
    check(
      failures,
      requestCount() === 0,
      `made ${requestCount()} origin requests with invalid proxy configuration`
    );
    return failures;
  });

  await scenario('batch-stdin-boundaries', async () => {
    const failures = [];
    const args = ['link', '--batch', '--base-url', base];
    for (const input of [
      'USRC17607839\n{"input":',
      Buffer.from([0xc3, 0x28, 0x0a]),
      'x'.repeat(16_385),
    ]) {
      failures.push(
        ...(
          await expectJsonFailure(args, 2, { code: 'INVALID_INPUT' }, { input })
        ).failures
      );
    }
    failures.push(
      ...(
        await expectJsonFailure(
          [...args, '--concurrency=0x2'],
          2,
          { code: 'USAGE_ERROR' },
          { input: 'USRC17607839' }
        )
      ).failures
    );
    check(
      failures,
      requestCount() === 0,
      `sent ${requestCount()} requests for invalid batches`
    );

    setHandler(json(choiceBody));
    const duplicate = '{"input":"USRC17607839"}';
    const result = await run(args, {
      input: `\ufeff${duplicate}\r\n\r\n${`${duplicate}\r\n`.repeat(127)}${duplicate}`,
    });
    failures.push(...contract(result));
    check(
      failures,
      result.code === 0 && result.stderr === '',
      `valid batch exited ${result.code}`
    );
    const lines = result.stdout
      .trim()
      .split('\n')
      .map(line => JSON.parse(line));
    check(
      failures,
      lines.length === 129 &&
        lines.every(
          (line, index) =>
            line.index === index &&
            line.ok === true &&
            line.input === 'USRC17607839'
        ),
      'batch output did not preserve inputs and order'
    );
    check(
      failures,
      requestCount() === 1,
      `duplicate burst sent ${requestCount()} requests`
    );
    return failures;
  });

  await scenario('large-proxy-error-json', async () => {
    const failures = [];
    for (const status of [502, 503]) {
      const before = requestCount();
      setHandler((_request, response) => {
        response.writeHead(status, {
          'Content-Type': 'text/html',
          'Retry-After': '0',
        });
        response.end(`<html>${'x'.repeat(1_100_000)}</html>`);
      });
      const { failures: errors, error } = await expectJsonFailure(
        ['api', 'openapi', '--base-url', base],
        1,
        {
          code: 'REQUEST_FAILED',
          status,
          retryable: true,
          retryAfterSeconds: 0,
        }
      );
      failures.push(...errors);
      check(
        failures,
        (error?.responseBody?.length ?? 0) <= 1_000,
        'oversized diagnostic snippet'
      );
      check(
        failures,
        requestCount() - before === 3,
        `HTTP ${status}: expected 3 attempts, got ${requestCount() - before}`
      );
    }
    return failures;
  });

  await scenario('missing-home', async () => {
    const root = await mkdtemp(join(tmpdir(), 'jovie-chaos-home-'));
    try {
      const home = join(root, 'missing');
      return (
        await expectJsonFailure(
          ['init'],
          2,
          { code: 'USAGE_ERROR' },
          { env: { HOME: home, USERPROFILE: home } }
        )
      ).failures;
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  if (process.platform !== 'win32') {
    await scenario('sigterm-mid-request', async () => {
      let arrived;
      const requested = new Promise(done => {
        arrived = done;
      });
      setHandler(() => arrived());
      const result = await run(
        ['api', 'openapi', '--base-url', base, '--json'],
        {
          onSpawn: child => requested.then(() => child.kill('SIGTERM')),
        }
      );
      const failures = contract(result);
      check(
        failures,
        result.signal === 'SIGTERM' && result.code === null,
        `SIGTERM ended with code ${result.code} signal ${result.signal}`
      );
      check(
        failures,
        result.stdout === '' && result.stderr === '',
        'printed partial output on interrupt'
      );
      return failures;
    });
  }
}

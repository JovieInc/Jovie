import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { git, readPlan, VIEWPORTS } from './plan.mjs';
import {
  advisoryMessage,
  exitCode,
  makeReceipt,
  parsePrNote,
  prNote,
  validateReceipt,
} from './receipt.mjs';

const MAX_REVIEW_CALLS = 24;

export async function reviewCaptures(
  captures,
  { image, reviewer = undefined, clock = () => performance.now() }
) {
  let calls = 0;
  let interrupted = false;
  const screens = [];
  for (const target of captures) {
    const { route, source, persona, viewport, captureMs } = target;
    const screen = {
      route,
      source,
      persona,
      width: VIEWPORTS[viewport],
      theme: 'dark',
      status: 'unavailable',
      model: null,
      findings: [],
      imageSha256: null,
      captureMs,
      reviewMs: 0,
      costUsd: 0,
    };
    screens.push(screen);
    if (target.status !== 'captured') continue;
    const { bytes, path } = await image(target);
    screen.imageSha256 = createHash('sha256').update(bytes).digest('hex');
    if (!reviewer) {
      screen.status = 'captured';
    } else if (!interrupted && calls < MAX_REVIEW_CALLS) {
      calls++;
      screen.model = reviewer.model;
      const started = clock();
      try {
        screen.findings = await reviewer.review(
          path,
          `${route}, ${screen.width}px wide, dark mode, synthetic fixture`
        );
        screen.status = 'scored';
      } catch {
        interrupted = true;
      } finally {
        screen.reviewMs = Math.round(clock() - started);
      }
    }
  }
  return screens;
}

function checkCheckout(head) {
  if (
    git('rev-parse', 'HEAD') !== head ||
    git('status', '--porcelain', '--untracked-files=normal')
  )
    throw new Error(
      'Commit changes and use a clean checkout at the requested head before capturing'
    );
}

async function storedReceipt(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function main(args) {
  const { values } = parseArgs({
    args,
    options: {
      advisory: { type: 'boolean' },
      base: { type: 'string' },
      event: { type: 'string' },
      head: { type: 'string' },
      help: { type: 'boolean' },
      'pr-note': { type: 'boolean' },
      review: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(`Usage: pnpm eyes:check [--base origin/main] [--review | --pr-note]
Capture only by default; review requires approved synthetic screenshot egress
and a logged-in Codex ChatGPT subscription. Results are stored under Git's
local eyes directory. Use --pr-note to share only the redacted receipt in the PR.
Exit codes: 0 clean/no UI; 1 severe, high-confidence findings; 2 unscored/unavailable.
Hook/CI use --advisory: validate a receipt without running a browser or model.`);
    return 0;
  }
  if (
    [values.advisory, values.review, values['pr-note']].filter(Boolean).length >
      1 ||
    (values.event && !values.advisory)
  )
    throw new Error(
      'Choose one of --advisory, --review, or --pr-note; --event requires --advisory'
    );

  const event = values.event
    ? JSON.parse(await readFile(values.event, 'utf8'))
    : null;
  const pr = event?.pull_request;
  if (event && !/^[a-f0-9]{40}$/.test(pr?.head?.sha))
    throw new Error('GitHub event has no exact pull request head');
  if (pr && values.head && pr.head.sha !== values.head)
    throw new Error('GitHub event head does not match requested head');
  const plan = readPlan(
    pr?.head?.sha ?? values.head,
    values.base ?? pr?.base?.sha
  );
  const dir = git('rev-parse', '--path-format=absolute', '--git-path', 'eyes');
  const path = join(dir, `${plan.head}.json`);
  if (values.advisory) {
    const receipt = pr ? parsePrNote(pr.body) : await storedReceipt(path);
    console.log(`[eyes] advisory: ${advisoryMessage(plan, receipt)}`);
    return 0;
  }
  if (values['pr-note']) {
    const receipt = await storedReceipt(path);
    const problem = validateReceipt(plan, receipt);
    if (problem) throw new Error(problem);
    console.log(prNote(receipt));
    return 0;
  }
  const started = performance.now();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const run = await mkdtemp(join(dir, `${plan.head.slice(0, 8)}-`));
  let screens = [];
  let missing = [];
  if (plan.routes.length || plan.stories.length) {
    try {
      const { capture, screenshotPath, visionReviewer } = await import(
        './runtime.mjs'
      );
      checkCheckout(plan.head);
      const result = await capture(plan, run);
      checkCheckout(plan.head);
      missing = result.missing;
      for (const error of result.errors) console.error(`[eyes] ${error}`);
      let reviewer;
      if (values.review) {
        try {
          if (missing.length || plan.missing.length)
            throw new Error('Incomplete screen plan; no images sent');
          reviewer = visionReviewer();
        } catch (error) {
          console.error(`[eyes] ${error.message}`);
        }
      }
      screens = await reviewCaptures(result.captures, {
        image: async target => {
          const picture = screenshotPath(target.batchDir, target.path);
          return { bytes: await readFile(picture), path: picture };
        },
        reviewer,
      });
      if (reviewer && screens.some(screen => screen.status === 'unavailable'))
        console.error(
          '[eyes] capture or review unavailable; check local capture log and Codex subscription'
        );
    } catch (error) {
      console.error(`[eyes] ${error.message}`);
      missing = [...plan.routes, ...plan.stories];
    }
  }
  const receipt = makeReceipt(
    plan,
    screens,
    missing,
    Math.round(performance.now() - started)
  );
  const problem = validateReceipt(plan, receipt);
  if (problem) throw new Error(problem);
  const draft = join(run, 'receipt.json');
  await writeFile(draft, `${JSON.stringify(receipt, null, 2)}\n`, {
    mode: 0o600,
  });
  await rename(draft, path);
  console.log(
    `[eyes] ${advisoryMessage(plan, receipt)}\nReceipt: ${path}\nLocal capture: ${run}`
  );
  for (const screen of screens) {
    for (const finding of screen.findings) {
      console.log(
        `${screen.route} @ ${screen.width}: ${finding.severity}/${finding.confidence} ${finding.finding}`
      );
    }
  }
  return exitCode(receipt.status);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const args = process.argv.slice(2);
  try {
    process.exitCode = await main(args);
  } catch (error) {
    const advisory = args.includes('--advisory');
    console.error(
      `[eyes] ${advisory ? 'advisory: unable to validate receipt' : error.message}`
    );
    process.exitCode = exitCode('unavailable', advisory);
  }
}

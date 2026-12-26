/**
 * REST stand-ins for the GitHub CLI pull-request subcommands pr-open runs (JOV-17877 follow-up).
 *
 * The CLI's create, view, edit, close, ready and merge subcommands go through GitHub GraphQL. Some cloud
 * sessions are refused GraphQL outright, so after #29530 fixed admission, pr-open
 * still could not create, edit, close or arm a PR there. When a call is refused for
 * that reason, and only then, the same intent runs over the REST API instead.
 *
 * Limits, on purpose:
 * - Only the exact argument shapes below are translated. Anything else keeps its
 *   original refusal, so an unknown call never silently changes meaning.
 * - `pr merge` translates only `--auto` (arm native auto-merge, which still waits
 *   for required checks and the merge queue) and `--disable-auto`. A direct merge
 *   is never translated.
 * - `pr view` needs an explicit number. `closingIssuesReferences` has no REST
 *   equivalent and comes back empty, which can only remove an optional evidence
 *   source, never add one.
 * - Raw GraphQL API calls are not translated at all.
 */

const GRAPHQL_REFUSAL =
  /GraphQL is not available|api\.github\.com\/graphql\)?\s*$|HTTP 403:[^\n]*graphql/im;

/** True only when GitHub refused the call because GraphQL is unavailable here. */
export function isGraphqlRefusal(result) {
  if (!result || result.status === 0) return false;
  return GRAPHQL_REFUSAL.test(`${result.stderr ?? ''}\n${result.stdout ?? ''}`);
}

/** Split `gh` argv into positionals and flags; repeated flags collect into arrays. */
function parseArgs(args, booleanFlags) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (booleanFlags.has(name)) {
      flags[name] = true;
      continue;
    }
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) return null;
    i += 1;
    if (name === 'label') (flags.label ??= []).push(value);
    else if (name in flags) return null;
    else flags[name] = value;
  }
  return { positional, flags };
}

const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const NUMBER = /^[1-9][0-9]*$/;

function only(flags, allowed) {
  return Object.keys(flags).every(name => allowed.includes(name));
}

const VIEW_FIELDS = {
  number: pr => pr.number,
  title: pr => pr.title,
  body: pr => pr.body ?? '',
  labels: pr => (pr.labels ?? []).map(label => ({ name: label.name })),
  headRefName: pr => pr.head?.ref,
  headRefOid: pr => pr.head?.sha,
  baseRefName: pr => pr.base?.ref,
  baseRefOid: pr => pr.base?.sha,
  url: pr => pr.html_url,
  changedFiles: pr => pr.changed_files,
  isDraft: pr => pr.draft === true,
  state: pr => (pr.merged_at ? 'MERGED' : String(pr.state ?? '').toUpperCase()),
  closingIssuesReferences: () => [],
};

/**
 * The REST plan for one `gh` porcelain call, or null when it has no safe
 * translation. Each step is CLI argv for a REST call; `render` turns the step outputs into
 * what the porcelain call would have printed.
 *
 * @param {string[]} args gh argv as pr-open passes it
 * @param {{ readFile: (path: string) => string }} io
 * @returns {{ steps: string[][], next?: (created: any) => string[][], render: (outputs: any[]) => string } | null}
 */
export function restPlan(args, { readFile }) {
  const [group, command, ...rest] = args;
  if (group === 'pr' && command === 'create') {
    const parsed = parseArgs(rest, new Set(['draft']));
    if (!parsed || parsed.positional.length) return null;
    const { flags } = parsed;
    if (
      !only(flags, [
        'head',
        'repo',
        'base',
        'title',
        'body-file',
        'draft',
        'label',
      ])
    )
      return null;
    if (
      !REPO.test(flags.repo ?? '') ||
      !flags.head ||
      !flags.base ||
      !flags.title ||
      !flags['body-file']
    )
      return null;
    const body = readFile(flags['body-file']);
    const steps = [
      [
        'api',
        '-X',
        'POST',
        `repos/${flags.repo}/pulls`,
        '-f',
        `title=${flags.title}`,
        '-f',
        `head=${flags.head}`,
        '-f',
        `base=${flags.base}`,
        '-f',
        `body=${body}`,
        ...(flags.draft ? ['-F', 'draft=true'] : []),
      ],
    ];
    const labels = flags.label ?? [];
    return {
      steps,
      // Labels need the new number, so they run after the create.
      next: created =>
        labels.length
          ? [
              [
                'api',
                '-X',
                'POST',
                `repos/${flags.repo}/issues/${created.number}/labels`,
                ...labels.flatMap(label => ['-f', `labels[]=${label}`]),
              ],
            ]
          : [],
      render: ([created]) => `${created.html_url}\n`,
    };
  }
  if (group === 'pr' && command === 'view') {
    const parsed = parseArgs(rest, new Set());
    if (
      !parsed ||
      parsed.positional.length !== 1 ||
      !NUMBER.test(parsed.positional[0])
    )
      return null;
    const { flags } = parsed;
    if (
      !only(flags, ['repo', 'json']) ||
      !REPO.test(flags.repo ?? '') ||
      !flags.json
    )
      return null;
    const fields = flags.json.split(',');
    if (!fields.every(field => field in VIEW_FIELDS)) return null;
    return {
      steps: [['api', `repos/${flags.repo}/pulls/${parsed.positional[0]}`]],
      render: ([pr]) =>
        JSON.stringify(
          Object.fromEntries(
            fields.map(field => [field, VIEW_FIELDS[field](pr)])
          )
        ),
    };
  }
  if (group === 'pr' && command === 'edit') {
    const parsed = parseArgs(rest, new Set());
    if (
      !parsed ||
      parsed.positional.length !== 1 ||
      !NUMBER.test(parsed.positional[0])
    )
      return null;
    const { flags } = parsed;
    if (
      !only(flags, ['repo', 'body-file']) ||
      !REPO.test(flags.repo ?? '') ||
      !flags['body-file']
    )
      return null;
    const number = parsed.positional[0];
    return {
      steps: [
        [
          'api',
          '-X',
          'PATCH',
          `repos/${flags.repo}/pulls/${number}`,
          '-f',
          `body=${readFile(flags['body-file'])}`,
        ],
      ],
      render: ([pr]) => `${pr.html_url}\n`,
    };
  }
  if (group === 'pr' && command === 'close') {
    const parsed = parseArgs(rest, new Set());
    if (
      !parsed ||
      parsed.positional.length !== 1 ||
      !NUMBER.test(parsed.positional[0])
    )
      return null;
    const { flags } = parsed;
    if (!only(flags, ['repo', 'comment']) || !REPO.test(flags.repo ?? ''))
      return null;
    const number = parsed.positional[0];
    return {
      steps: [
        ...(flags.comment
          ? [
              [
                'api',
                '-X',
                'POST',
                `repos/${flags.repo}/issues/${number}/comments`,
                '-f',
                `body=${flags.comment}`,
              ],
            ]
          : []),
        [
          'api',
          '-X',
          'PATCH',
          `repos/${flags.repo}/pulls/${number}`,
          '-f',
          'state=closed',
        ],
      ],
      render: () => '',
    };
  }
  if (group === 'pr' && command === 'ready') {
    const parsed = parseArgs(rest, new Set(['undo']));
    if (
      !parsed ||
      parsed.positional.length !== 1 ||
      !NUMBER.test(parsed.positional[0])
    )
      return null;
    const { flags } = parsed;
    if (!only(flags, ['repo', 'undo']) || !REPO.test(flags.repo ?? ''))
      return null;
    const route = flags.undo ? 'convert_to_draft' : 'ready_for_review';
    return {
      steps: [
        [
          'api',
          '-X',
          'POST',
          `repos/${flags.repo}/pulls/${parsed.positional[0]}/ccr/${route}`,
        ],
      ],
      render: () => '',
    };
  }
  if (group === 'pr' && command === 'merge') {
    const parsed = parseArgs(rest, new Set(['auto', 'squash', 'disable-auto']));
    if (
      !parsed ||
      parsed.positional.length !== 1 ||
      !NUMBER.test(parsed.positional[0])
    )
      return null;
    const { flags } = parsed;
    if (!REPO.test(flags.repo ?? '')) return null;
    const path = `repos/${flags.repo}/pulls/${parsed.positional[0]}/ccr/auto_merge`;
    // Arm or disarm native auto-merge only. A direct merge is never translated.
    if (flags.auto && flags.squash && only(flags, ['repo', 'auto', 'squash']))
      return {
        steps: [['api', '-X', 'PUT', path, '-f', 'merge_method=squash']],
        render: () => '',
      };
    if (flags['disable-auto'] && only(flags, ['repo', 'disable-auto']))
      return { steps: [['api', '-X', 'DELETE', path]], render: () => '' };
    return null;
  }
  if (group === 'issue' && command === 'view') {
    const parsed = parseArgs(rest, new Set());
    if (
      !parsed ||
      parsed.positional.length !== 1 ||
      !NUMBER.test(parsed.positional[0])
    )
      return null;
    const { flags } = parsed;
    if (
      !only(flags, ['repo', 'json']) ||
      !REPO.test(flags.repo ?? '') ||
      flags.json !== 'body'
    )
      return null;
    return {
      steps: [['api', `repos/${flags.repo}/issues/${parsed.positional[0]}`]],
      render: ([issue]) => JSON.stringify({ body: issue.body ?? '' }),
    };
  }
  return null;
}

function parseJson(stdout) {
  const text = String(stdout ?? '').trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Wrap a `gh` runner so a call GitHub refuses for want of GraphQL runs its REST
 * plan instead. Any other result, success or failure, is returned unchanged, and a
 * call with no plan keeps its original refusal. The first failing REST step stops
 * the plan and its failure is what the caller sees.
 */
// The shared client spaces GitHub writes at least 1 s apart (providers.json
// minWriteIntervalMs) and counts the refused porcelain call as a write. pr-open
// sends its writes with --once, which defers instead of waiting, so a REST write
// sent straight after the refusal was always deferred (exit 75). Pause past the
// spacing before each REST write; reads need no pause.
export const WRITE_GAP_MS = 1100;

const sleepSync = ms =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const isWrite = step => step[1] === '-X' && step[2] !== 'GET';

export function withRestFallback(run, { readFile, pause = sleepSync }) {
  return (cwd, args, options = {}) => {
    const first = run(cwd, args, options);
    if (!isGraphqlRefusal(first)) return first;
    let plan;
    try {
      plan = restPlan(args, { readFile });
    } catch (error) {
      return {
        status: 1,
        stdout: '',
        stderr: `rest-fallback: ${error.message}`,
      };
    }
    if (!plan) return first;
    const outputs = [];
    const runSteps = steps => {
      for (const step of steps) {
        if (isWrite(step)) pause(WRITE_GAP_MS);
        const result = run(cwd, step, options);
        if (result.status !== 0) return result;
        const value = parseJson(result.stdout);
        if (value === null)
          return {
            status: 1,
            stdout: '',
            stderr: `rest-fallback: unreadable response from ${step[step.indexOf('-X') + 2] ?? step[1]}`,
          };
        outputs.push(value);
      }
      return null;
    };
    const failed = runSteps(plan.steps);
    if (failed) return failed;
    if (plan.next) {
      const more = runSteps(plan.next(outputs[0]));
      if (more) return more;
    }
    return { status: 0, stdout: plan.render(outputs), stderr: '' };
  };
}

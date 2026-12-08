import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';

const guardPath = '.github/scripts/app-store-submit-hold.sh';
const shellGuard = 'bash ' + guardPath + ' || exit 1';
const rubyGuard = 'sh("bash ' + guardPath + '")';
const holdVariable = '$' + '{{ vars.APP_STORE_SUBMIT_HOLD }}';
const submitAction =
  /\b(?:upload_to_app_store|submit_to_app_store|appStoreVersionSubmissions|appStoreVersionReleaseRequests|reviewSubmissions|reviewSubmissionItems|betaAppReviewSubmissions)\b/i;
const deliverCommand =
  /(?:^|[;&|])\s*deliver\b|\bfastlane\s+(?:(?:ios|run)\s+)?deliver\b|\bdeliver\s*\(|fastlane\/(?:deliver|app[-_]store)/im;
const submitOption =
  /\b(?:submit_for_review|distribute_external)\s*[:=]\s*(?!["']?false(?=["'\s,)}]|$))\S|--(?:submit_for_review|distribute_external)\b(?!\s+false\b)/i;

function activeLines(source) {
  return source
    .split(/\r?\n/)
    .filter(line => line.trim() && !line.trimStart().startsWith('#'));
}

export function workflowViolations(source) {
  const failures = [];
  const workflow = load(source);
  for (const [jobId, job] of Object.entries(workflow?.jobs ?? {})) {
    for (const [index, step] of (job.steps ?? []).entries()) {
      const lines = activeLines(step.run ?? '');
      const options = JSON.stringify({
        ...workflow.env,
        ...job.env,
        ...step.env,
        ...step.with,
      });
      // Quoted YAML keys and values are normalized for the option matcher.
      const commands = [step.uses, ...lines, options.replaceAll('"', '')].join(
        '\n'
      );
      if (
        !submitAction.test(commands) &&
        !deliverCommand.test(commands) &&
        !submitOption.test(commands)
      )
        continue;

      if (
        lines[0]?.trim() !== shellGuard ||
        (step.shell ??
          job.defaults?.run?.shell ??
          workflow.defaults?.run?.shell) !== 'bash' ||
        step.env?.APP_STORE_SUBMIT_HOLD !== holdVariable ||
        (step['continue-on-error'] !== undefined &&
          step['continue-on-error'] !== false) ||
        (job['continue-on-error'] !== undefined &&
          job['continue-on-error'] !== false)
      ) {
        failures.push(
          jobId +
            ' step ' +
            (index + 1) +
            ' must start with ' +
            shellGuard +
            ' in Bash and map APP_STORE_SUBMIT_HOLD from the repository variable'
        );
      }
    }
  }
  return failures;
}

export function fastfileViolations(source) {
  const lines = source.split(/\r?\n/);
  const failures = [];
  for (const [index, line] of lines.entries()) {
    const command = line.trim();
    if (command.startsWith('#')) continue;
    if (
      !submitAction.test(command) &&
      !deliverCommand.test(command) &&
      !submitOption.test(command)
    )
      continue;

    // Fastlane keyword arguments can span lines. Locate the opening action
    // when a submit flag appears on an indented continuation.
    let actionIndex = index;
    if (
      !submitAction.test(command) &&
      /^(?:submit_for_review|distribute_external)\s*:/.test(command)
    ) {
      const indent = line.length - line.trimStart().length;
      while (
        actionIndex > 0 &&
        (!lines[actionIndex].trim() ||
          lines[actionIndex].trimStart().startsWith('#') ||
          lines[actionIndex].search(/\S/) >= indent)
      ) {
        actionIndex -= 1;
      }
      if (
        !/^\s*(?:upload_to_testflight|pilot|deliver|upload_to_app_store)\s*\(/.test(
          lines[actionIndex]
        )
      ) {
        actionIndex = index;
      }
    }

    const action = lines[actionIndex];
    const indent = action.match(/^\s*/)[0];
    if (lines[actionIndex - 1] !== indent + rubyGuard) {
      failures.push(
        'line ' + (index + 1) + ' must be guarded with ' + rubyGuard
      );
    }
  }
  return failures;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const workflows = '.github/workflows';
  const failures = readdirSync(workflows)
    .filter(path => /\.ya?ml$/.test(path))
    .flatMap(path => {
      const file = join(workflows, path);
      return workflowViolations(readFileSync(file, 'utf8')).map(
        failure => file + ': ' + failure
      );
    });
  failures.push(
    ...fastfileViolations(readFileSync('fastlane/Fastfile', 'utf8')).map(
      failure => 'fastlane/Fastfile: ' + failure
    )
  );
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('Jovie iOS App Store submission guards verified.');
  }
}

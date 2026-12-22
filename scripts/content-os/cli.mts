import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  buildJudgePrompt,
  type JudgeTransport,
} from '../../packages/copy/judge.ts';
import { routedTransport } from '../../packages/copy/transport.ts';
import { runPreflightCli } from '../../packages/preflight/cli.ts';
import { isAskPreflight, runAskPreflight } from '../lib/ask-preflight.mjs';
import {
  exportContentProject,
  generateProject,
  readHistory,
  renderProject,
  saveRevision,
  setLock,
} from './project.mts';
import { planStoryboard, writeStoryboard } from './storyboard.mts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const usage = `Content OS P0 (repo-local; uses the authenticated Codex subscription CLI)
  pnpm jovie script "<idea>" [--output <directory>] [--model openai/<model>]
  pnpm jovie script --input <transcript.txt> [--output <directory>]
  pnpm jovie script show <directory> [--json]
  pnpm jovie script export <directory>
  pnpm jovie script lock <directory> <B-number>
  pnpm jovie script unlock <directory> <B-number>
  pnpm jovie script regenerate <directory> --feedback "<revision request>"
  pnpm jovie script storyboard <directory> --approved-revision <number> --set <ref> --outfit <ref>
  pnpm jovie preflight <directory|subtitles.srt|cues.json> [--destination <name>] (run with --help)
  pnpm jovie preflight "<ask>" [--json]   (or --ask <word>; JovieInc/ci canon/PREFLIGHT.md at the pinned ci SHA)
Each script change appends an immutable revision to <directory>/project.jsonl.
show renders the full cited package; --json includes inspectable lock state.`;

export async function runContentCli(
  argv: string[],
  dependencies: {
    send?: JudgeTransport;
    stdout?: (text: string) => void;
    stderr?: (text: string) => void;
  } = {}
): Promise<number> {
  const out =
    dependencies.stdout ??
    (text => process.stdout.write(text.endsWith('\n') ? text : `${text}\n`));
  const err =
    dependencies.stderr ?? (text => process.stderr.write(`${text}\n`));
  if (argv[0] === 'preflight' && isAskPreflight(argv.slice(1)))
    return runAskPreflight(argv.slice(1), {
      stdout: out,
      stderr: text => err(text.replace(/\n$/, '')),
    }).catch(error => {
      err(error instanceof Error ? error.message : String(error));
      return 1;
    });
  if (argv[0] === 'preflight')
    return runPreflightCli(argv.slice(1), { stdout: out, stderr: err });
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        'approved-revision': { type: 'string' },
        feedback: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
        input: { type: 'string' },
        json: { type: 'boolean' },
        model: { type: 'string' },
        output: { type: 'string' },
        outfit: { type: 'string' },
        set: { type: 'string' },
      },
    });
    if (values.help || argv.length === 0) {
      out(usage);
      return 0;
    }
    if (positionals[0] !== 'script')
      throw new Error('Expected script command.');
    const action = positionals[1];
    const {
      'approved-revision': approvedRevision,
      set: setRef,
      outfit: outfitRef,
    } = values;
    if (action === 'storyboard') {
      const directory = positionals[2];
      if (
        positionals.length !== 3 ||
        !directory ||
        !approvedRevision ||
        !/^[1-9]\d*$/.test(approvedRevision) ||
        !setRef ||
        !outfitRef ||
        values.input !== undefined ||
        values.output !== undefined ||
        values.model !== undefined ||
        values.feedback !== undefined
      ) {
        throw new Error(
          'Provide a project directory, --approved-revision, --set, and --outfit.'
        );
      }
      const dir = resolve(directory);
      const project = readHistory(dir).find(
        revision => revision.revision === Number(approvedRevision)
      );
      if (!project) throw new Error('Approved script revision does not exist.');
      const board = planStoryboard(project, { setRef, outfitRef });
      const path = writeStoryboard(dir, board);
      out(values.json ? JSON.stringify(board) : path);
      return 0;
    }
    if (
      approvedRevision !== undefined ||
      setRef !== undefined ||
      outfitRef !== undefined
    ) {
      throw new Error(
        '--approved-revision, --set, and --outfit require storyboard.'
      );
    }
    const editing = ['lock', 'unlock', 'regenerate', 'show', 'export'].includes(
      action ?? ''
    );
    if (editing && (values.input || values.output))
      throw new Error(
        'Editing uses the existing project directory; --input/--output are generation-only.'
      );
    if (action !== 'regenerate' && values.feedback)
      throw new Error('--feedback requires regenerate.');
    if (editing && action !== 'regenerate' && values.model)
      throw new Error('--model requires generation or regeneration.');
    if (editing && !positionals[2])
      throw new Error('Provide an existing project directory.');
    const expected =
      action === 'lock' || action === 'unlock'
        ? 4
        : editing
          ? 3
          : values.input
            ? 1
            : 2;
    if (positionals.length !== expected || (values.input && action))
      throw new Error(
        'Incorrect arguments. Quote ideas and feedback that contain spaces.'
      );
    const dir = resolve(
      editing
        ? positionals[2]
        : (values.output ?? `content-projects/${randomUUID()}`)
    );
    if (!editing && existsSync(join(dir, 'project.jsonl')))
      throw new Error('Project already exists. Use script regenerate.');
    if (action === 'export') {
      if (values.json) throw new Error('Export already outputs JSON Lines.');
      const history = exportContentProject(dir);
      if (dependencies.stdout) dependencies.stdout(history);
      else process.stdout.write(history);
      return 0;
    }
    const previous = editing ? readHistory(dir).at(-1) : undefined;
    if (action === 'show' && previous) {
      out(values.json ? JSON.stringify(previous) : renderProject(previous));
      return 0;
    }
    if ((action === 'lock' || action === 'unlock') && previous) {
      const project = setLock(previous, positionals[3], action === 'lock');
      saveRevision(dir, project);
      out(
        values.json
          ? JSON.stringify(project)
          : `Revision ${project.revision}: ${project.event}. ${dir}/project.jsonl`
      );
      return 0;
    }
    const rawInput =
      previous?.rawInput ??
      (values.input
        ? readFileSync(resolve(values.input), 'utf8')
        : (action ?? ''));
    if (!rawInput.trim() || Buffer.byteLength(rawInput) > 100_000)
      throw new Error('Input must contain 1 to 100000 bytes of text.');
    const model = values.model ?? previous?.model ?? 'openai/default';
    if (
      !model?.startsWith('openai/') ||
      !/^openai\/[a-zA-Z0-9.-]+$/.test(model)
    )
      throw new Error(
        'Choose an openai/<model> subscription model for live research.'
      );
    const voice =
      buildJudgePrompt('', {
        register: 'founder-tim',
        tier: 'standard',
        audience: 'Tim White vlog viewers',
        goal: 'Explore a question through evidence',
        facts: [],
      }).prompt + readFileSync(resolve(root, 'canon/VOICE.md'), 'utf8');
    const project = await generateProject({
      rawInput,
      model,
      previous,
      canon:
        previous?.canon ??
        JSON.parse(
          readFileSync(resolve(root, 'canon/content-os.json'), 'utf8')
        ),
      voice,
      feedback: values.feedback,
      send: dependencies.send ?? routedTransport(),
      onStage: stage => err(`Content OS: ${stage}`),
    });
    saveRevision(dir, project);
    out(
      values.json
        ? JSON.stringify({ directory: dir, project })
        : `${renderProject(project)}\nSaved: ${dir}/project.jsonl`
    );
    return 0;
  } catch (error) {
    err(
      `Content OS: ${error instanceof Error ? error.message : String(error)}`
    );
    return 1;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = await runContentCli(process.argv.slice(2));

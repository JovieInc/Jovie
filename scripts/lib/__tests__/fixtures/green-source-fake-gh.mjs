#!/usr/bin/env node
/**
 * Hermetic `gh` stand-in for green-source controller tests.
 * Reads fixture data from GREEN_SOURCE_FAKE_DIR (written per controller run).
 * Kept as a committed Node shim so each test avoids rewriting a bash script.
 */
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const dir = process.env.GREEN_SOURCE_FAKE_DIR;
if (!dir) {
  process.stderr.write('GREEN_SOURCE_FAKE_DIR is required\n');
  process.exit(1);
}

const args = process.argv.slice(2);
if (args[0] === 'api' && args[1] === '--include') {
  args.splice(1, 1);
}

appendFileSync(
  join(dir, 'calls.log'),
  `${args[0] ?? ''} ${args[1] ?? ''} ${args[2] ?? ''}\n`
);

let jqExpr = '';
let query = '';
let cursor = '';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--jq') jqExpr = args[i + 1] ?? '';
  if (args[i]?.startsWith('query=')) query = args[i].slice('query='.length);
  if (args[i]?.startsWith('endCursor='))
    cursor = args[i].slice('endCursor='.length);
}

function emit(text) {
  if (!jqExpr) {
    // Synchronous: every branch exits next, which cuts off a large async write.
    writeFileSync(1, text);
    return;
  }
  // Match the prior bash fixture: pipe JSON through jq -r when --jq is set.
  const result = spawnSync('jq', ['-r', jqExpr], {
    input: text,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    process.stderr.write(result.stderr || 'jq failed\n');
    process.exit(result.status ?? 1);
  }
  process.stdout.write(result.stdout);
}

function emitJson(value) {
  emit(typeof value === 'string' ? value : JSON.stringify(value));
}

const head = `${args[0] ?? ''} ${args[1] ?? ''}`;

if (head === 'pr list') {
  if (process.env.COHORT_RESOURCE_LIMIT === '1') {
    process.stderr.write(
      'GraphQL: Resource limits for this query exceeded. (repository.pullRequests.nodes.1.number)\n'
    );
    process.exit(1);
  }
  emit(readFileSync(join(dir, 'snapshot.json'), 'utf8'));
  process.exit(0);
}

if (head === 'pr checks') {
  emit(readFileSync(join(dir, 'checks.json'), 'utf8'));
  process.exit(0);
}

if (head.startsWith('api repos/JovieInc/Jovie/') && process.env.SOURCE_PROOF) {
  const proof = JSON.parse(process.env.SOURCE_PROOF);
  const page = proof[args[1]];
  if (!page) process.exit(1);
  emitJson(page);
  process.exit(0);
}

if (head === 'api graphql') {
  if (query.includes('pullRequests(states:OPEN')) {
    const nonDraft = Number(process.env.FAKE_NON_DRAFT_OPEN || '0');
    emitJson({
      data: {
        repository: {
          pullRequests: {
            nodes: Array.from({ length: nonDraft }, (_, i) => ({
              number: 900000 + i,
              isDraft: false,
            })),
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      },
    });
    process.exit(0);
  }
  if (query.includes('pullRequests(')) {
    const pageSizeMatch = /pullRequests\(first:(\d+)/.exec(query);
    const pageSize = pageSizeMatch ? Number(pageSizeMatch[1]) : NaN;
    if (!Number.isFinite(pageSize) || pageSize > 20) {
      process.stderr.write(
        'GraphQL: Resource limits for this query exceeded\n'
      );
      process.exit(1);
    }
    const start = Number(cursor || '0');
    appendFileSync(join(dir, 'pages.log'), `${start}\n`);
    if (
      process.env.NON_JSON_COHORT_PAGE_ONCE === String(start) &&
      !existsSync(join(dir, 'non-json-sent'))
    ) {
      writeFileSync(join(dir, 'non-json-sent'), '');
      process.stderr.write(
        "invalid character '<' looking for beginning of value\n"
      );
      process.exit(1);
    }
    if (process.env.FAIL_COHORT_PAGE === String(start)) {
      process.stderr.write('GraphQL: discovery page unavailable\n');
      process.exit(1);
    }
    const snapshot = JSON.parse(
      readFileSync(join(dir, 'snapshot.json'), 'utf8')
    );
    const nodes = snapshot.slice(start, start + pageSize).map(pr => ({
      ...pr,
      labels: { nodes: pr.labels },
    }));
    emitJson({
      data: {
        repository: {
          pullRequests: {
            nodes,
            pageInfo: {
              hasNextPage: snapshot.length > start + pageSize,
              endCursor: String(start + pageSize),
            },
          },
        },
      },
    });
    process.exit(0);
  }

  let n = '';
  for (const a of args) {
    if (a.startsWith('number=')) n = a.slice('number='.length);
  }
  const readsPath = join(dir, `reads-${n}`);
  let count = existsSync(readsPath)
    ? Number(readFileSync(readsPath, 'utf8').trim() || '0')
    : 0;
  count += 1;
  writeFileSync(readsPath, String(count));
  const states = JSON.parse(readFileSync(join(dir, 'states.json'), 'utf8'));
  let state = states[n];
  if (count >= 2 && process.env.STATE_AFTER_FIRST_READ) {
    const patch = JSON.parse(process.env.STATE_AFTER_FIRST_READ);
    state = {
      ...state,
      data: {
        ...state.data,
        repository: {
          ...state.data.repository,
          pullRequest: {
            ...state.data.repository.pullRequest,
            ...patch,
          },
        },
      },
    };
  }
  emitJson(state);
  process.exit(0);
}

if (args[0] === 'pr' && args[1] === 'view') {
  const n = args[2];
  const states = JSON.parse(readFileSync(join(dir, 'states.json'), 'utf8'));
  const pr = states[n]?.data?.repository?.pullRequest ?? {};
  emitJson({
    number: Number(n),
    title: pr.title ?? '',
    body: pr.body ?? '',
    labels: pr.labels?.nodes ?? pr.labels ?? [],
    headRefName: pr.headRefName ?? '',
    author: pr.author ?? { login: '' },
    isDraft: pr.isDraft === true,
    state: pr.state ?? 'OPEN',
    files: pr.files ?? [{ path: 'apps/web/lib/a.ts' }],
    changedFiles: pr.changedFiles ?? 1,
  });
  process.exit(0);
}

if (args[0] === 'pr' && args[1] === 'ready') {
  const draft = args.includes('--undo');
  const n = args[2];
  const states = JSON.parse(readFileSync(join(dir, 'states.json'), 'utf8'));
  states[n].data.repository.pullRequest.isDraft = draft;
  writeFileSync(join(dir, 'states.json'), JSON.stringify(states));
  process.exit(0);
}

if (
  args[0] === 'api' &&
  /repos\/.+\/commits\/.+\/check-suites/.test(args[1] ?? '')
) {
  if (process.env.FAIL_PUSH_EVIDENCE === '1') {
    process.stderr.write('push evidence unavailable\n');
    process.exit(1);
  }
  emit(readFileSync(join(dir, 'suites.json'), 'utf8'));
  process.exit(0);
}

if (args[0] === 'api' && /repos\/.+\/commits\/.+\/pulls$/.test(args[1] ?? '')) {
  const sha = (args[1] ?? '')
    .replace(/\/pulls$/, '')
    .split('/')
    .pop();
  const snapshot = JSON.parse(readFileSync(join(dir, 'snapshot.json'), 'utf8'));
  emitJson(
    snapshot.map(pr => ({
      number: pr.number,
      state: 'open',
      base: { ref: pr.baseRefName },
      head: { sha },
    }))
  );
  process.exit(0);
}

process.exit(0);

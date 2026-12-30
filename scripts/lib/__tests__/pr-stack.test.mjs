import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { evaluateDraftStackPolicy } from '../../invariants/draft-stack-policy.mjs';
import {
  confirmStackParent,
  finalizeStackChildPr,
  guardOpenPublication,
  stackPublicationBody,
} from '../pr-open-stack.mjs';
import {
  assertStackPublicationAllowed,
  gitRebaseUpdateRefs,
  hasNativeStackContract,
  renderNativeStackBlock,
  STACK_HEADING,
  STACK_MAX_DEPTH,
  stackDepth,
  upsertNativeStackBlock,
  walkStackChain,
} from '../pr-stack.mjs';

vi.useFakeTimers();
vi.setSystemTime(new Date('2026-12-13T00:00:00Z'));
afterAll(() => vi.useRealTimers());

const root = {
  number: 1,
  baseRefName: 'main',
  headRefName: 'feat/root',
  state: 'OPEN',
  createdAt: new Date().toISOString(),
  body: stackPublicationBody('root', {
    base: 'main',
    stackIntegrator: '@tim',
    stackDeadline: new Date(Date.now() + 86400000).toISOString(),
  }),
};
const child = {
  number: 2,
  baseRefName: root.headRefName,
  headRefName: 'feat/child',
  isDraft: true,
  body: STACK_HEADING,
  state: 'OPEN',
};

it('blocks orphaned ancestry, missing metadata and layer five', () => {
  expect(() =>
    walkStackChain(
      () => ({ status: 1, stdout: '', stderr: 'failed' }),
      '.',
      child
    )
  ).toThrow(/parent chain/);
  expect(
    evaluateDraftStackPolicy(child, [{ ...root, body: '' }, child]).errors
  ).toHaveLength(1);
  expect(
    evaluateDraftStackPolicy(child, [root, child, child, child]).errors
  ).toEqual([]);
  expect(
    evaluateDraftStackPolicy(child, [root, child, child, child, child])
      .errors[0]
  ).toMatch(/depth 5/);
});

it('resolves the parent before publishing and refuses invalid identifiers', () => {
  const args = { cmd: 'open', base: 'main', stackOn: 1 };
  const github = () => ({
    status: 0,
    stderr: '',
    stdout: JSON.stringify(root),
  });
  guardOpenPublication(github, '.', args, 'head');
  expect(args).toMatchObject({ draft: true, base: root.headRefName });
  expect(() =>
    guardOpenPublication(github, '.', { ...args, stackOn: NaN }, 'head')
  ).toThrow(/positive/);
});

it.each(['CLOSED', 'MERGED', 'moved', 'OPEN'])(
  'rechecks the parent after push: %s',
  state => {
    const args = { cmd: 'open', base: 'main', stackOn: 1 };
    const parent = { ...root, headRefOid: 'a'.repeat(40) };
    const github = () => ({
      status: 0,
      stderr: '',
      stdout: JSON.stringify(parent),
    });
    guardOpenPublication(github, '.', args, 'head');
    if (state === 'moved') parent.headRefOid = 'b'.repeat(40);
    else parent.state = state;
    const confirm = () => confirmStackParent(github, '.', args);
    if (state === 'OPEN') expect(confirm).not.toThrow();
    else expect(confirm).toThrow(/holding child/);
  }
);

it('restacks with update-refs and an explicit lease', () => {
  const calls = [];
  const sha = 'a'.repeat(40);
  gitRebaseUpdateRefs(
    (_, args) => {
      calls.push(args);
      return { status: 0, stderr: '', stdout: sha };
    },
    {
      cwd: '.',
      onto: 'origin/main',
      upstream: sha,
      branch: 'child',
      forceWithLease: sha,
    }
  );
  expect(calls[0]).toEqual([
    'rebase',
    '--update-refs',
    '--onto',
    'origin/main',
    sha,
    'child',
  ]);
  expect(calls[1]).toContain(`--force-with-lease=refs/heads/child:${sha}`);
});

/** Just enough of GitHub for one stack: pulls by number or head, stacks, edits. */
function fakeGithub(pulls, { stacks = [], linkStatus = 0 } = {}) {
  const writes = [];
  const ok = value => ({
    status: 0,
    stderr: '',
    stdout: typeof value === 'string' ? value : JSON.stringify(value),
  });
  const github = (_cwd, args) => {
    const route = args.find(arg => arg.startsWith('repos/')) ?? '';
    if (args[0] === 'pr' && args[1] === 'view')
      return ok(pulls.find(pr => String(pr.number) === args[2]));
    if (args[0] === 'pr' && args[1] === 'edit') {
      writes.push('edit');
      return ok('');
    }
    const head = /head=JovieInc:(.+)$/.exec(route)?.[1];
    if (head)
      return ok(
        pulls.filter(pr => pr.headRefName === decodeURIComponent(head))
      );
    if (args.includes('PATCH')) {
      const body = args.at(-1).replace(/^body=/, '');
      writes.push({ patch: route, body });
      return ok('{}');
    }
    if (/\/stacks/.test(route)) {
      writes.push({
        link: route.split('/Jovie/')[1],
        prs: args
          .filter(arg => arg.startsWith('pull_requests[]='))
          .map(arg => Number(arg.split('=')[1])),
      });
      return { ...ok('{}'), status: linkStatus, stderr: 'HTTP 422' };
    }
    const number = Number(route.split('/').at(-1));
    if (args.at(-1).includes('.stack.number'))
      return ok(
        String(stacks.find(stack => stack.prs.includes(number))?.number ?? '')
      );
    const pr = pulls.find(item => item.number === number);
    return ok(`${pr.authorLogin}\t${pr.createdAt}`);
  };
  return { github, writes };
}

const sha = 'a'.repeat(40);
const layer = (number, parent) => ({
  number,
  title: `layer ${number}`,
  body: 'work',
  state: 'OPEN',
  isDraft: parent !== undefined,
  baseRefName: parent ? `feat/${parent}` : 'main',
  headRefName: `feat/${number}`,
  headRefOid: sha,
  createdAt: new Date().toISOString(),
  authorLogin: 'claude[bot]',
});

describe('opening a stack', () => {
  it('names the root integrator and deadline itself', () => {
    const { github, writes } = fakeGithub([layer(1)]);
    const args = { cmd: 'open', base: 'main', stackOn: 1 };
    guardOpenPublication(github, '.', args, 'head');
    expect(args).toMatchObject({ base: 'feat/1', draft: true });
    expect(writes).toHaveLength(1);
    expect(writes[0].body).toContain('<!-- stack-integrator: claude -->');
    expect(writes[0].body).toContain(
      '<!-- stack-deadline: 2026-12-20T00:00:00.000Z -->'
    );
  });

  it('refuses a root older than the seven-day deadline', () => {
    const old = { ...layer(1), createdAt: '2026-12-01T00:00:00Z' };
    const { github, writes } = fakeGithub([old]);
    expect(() =>
      guardOpenPublication(
        github,
        '.',
        { cmd: 'open', base: 'main', stackOn: 1 },
        'head'
      )
    ).toThrow(/within seven days/);
    expect(writes).toEqual([]);
  });

  const finalize = (pulls, stackChain, options) => {
    const { github, writes } = fakeGithub(pulls, options);
    const dir = mkdtempSync(path.join(tmpdir(), 'pr-stack-'));
    const child = pulls.at(-1).number;
    const bodyFile = path.join(dir, 'body.md');
    try {
      const status = finalizeStackChildPr(
        github,
        '.',
        { stackOn: stackChain.at(-1), stackChain },
        {
          body: 'work',
          bodyFile,
          url: `https://github.com/JovieInc/Jovie/pull/${child}`,
        }
      );
      expect(readFileSync(bodyFile, 'utf8')).toContain(STACK_HEADING);
      return { status, writes };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('links the second layer before the edit that starts its checks', () => {
    const { status, writes } = finalize([layer(1), layer(2, 1)], [1]);
    expect(status).toBe(0);
    expect(writes).toEqual([{ link: 'stacks', prs: [1, 2] }, 'edit']);
  });

  it('adds a later layer to the stack its parents are in', () => {
    const pulls = [layer(1), layer(2, 1), layer(3, 2)];
    const { writes } = finalize(pulls, [1, 2], {
      stacks: [{ number: 9, prs: [1, 2] }],
    });
    expect(writes[0]).toEqual({ link: 'stacks/9/add', prs: [3] });
  });

  it('still opens the layer when GitHub refuses the link', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { status, writes } = finalize([layer(1), layer(2, 1)], [1], {
      linkStatus: 1,
    });
    expect(status).toBe(0);
    expect(writes.at(-1)).toBe('edit');
    expect(error.mock.calls[0][0]).toMatch(/checked after its parent lands/);
    error.mockRestore();
  });
});

describe('pr-stack contract', () => {
  it('renders the JOV-INV-020 native stack block', () => {
    const block = renderNativeStackBlock({
      linearLane: 'JOV-17148',
      rootPr: 10,
      rootSha: 'a'.repeat(40),
      parentPr: 10,
      parentSha: 'a'.repeat(40),
      layer: 1,
      integrator: 'tim',
      deadlineIso: '2026-12-16T00:00:00Z',
      includeRootMarkers: true,
    });
    expect(block).toMatch(/## Native stack contract \(JOV-INV-020\)/);
    expect(block).toMatch(/Linear lane: JOV-17148/);
    expect(block).toMatch(/<!-- stack-integrator: tim -->/);
  });

  it('upserts the contract block in an existing body', () => {
    const body = `Summary\n\n${STACK_HEADING}\n-old`;
    const next = upsertNativeStackBlock(body, '- Layer: 2/4');
    expect(next).toMatch(/Layer: 2\/4/);
    expect(next).not.toMatch(/-old/);
  });
});

describe('stack publication guard', () => {
  it('refuses ready on a non-main child', () => {
    expect(() =>
      assertStackPublicationAllowed({
        base: 'feat/parent',
        ready: true,
        forceStackLand: false,
      })
    ).toThrow(/must stay draft/);
  });
});

describe('draft stack policy evaluation', () => {
  it('requires draft + contract for non-main bases', () => {
    const chain = [
      { number: 1, baseRefName: 'main', headRefName: 'feat/root' },
      { number: 2, baseRefName: 'feat/a', headRefName: 'feat/a-child' },
    ];
    const { errors } = evaluateDraftStackPolicy(
      {
        number: 2,
        baseRefName: 'feat/a',
        isDraft: false,
        body: 'no contract',
      },
      chain
    );
    expect(errors.some(e => e.includes('must stay draft'))).toBe(true);
    expect(errors.some(e => e.includes(STACK_HEADING))).toBe(true);
  });

  it('passes a shallow draft child with contract', () => {
    const body = `${STACK_HEADING}\n- Layer: 2/${STACK_MAX_DEPTH}`;
    const chain = [
      root,
      { number: 2, baseRefName: 'feat/a', headRefName: 'feat/a-child' },
    ];
    expect(
      evaluateDraftStackPolicy(
        { number: 2, baseRefName: 'feat/a', isDraft: true, body },
        chain
      ).errors.length
    ).toBe(0);
    expect(stackDepth(chain)).toBe(2);
    expect(hasNativeStackContract(body)).toBe(true);
  });
});

import { afterAll, describe, expect, it, vi } from 'vitest';
import { evaluateDraftStackPolicy } from '../../invariants/draft-stack-policy.mjs';
import {
  confirmStackParent,
  guardOpenPublication,
  stackPublicationBody,
} from '../pr-open-stack.mjs';
import {
  assertStackPublicationAllowed,
  gitRebaseUpdateRefs,
  hasNativeStackContract,
  linkPullRequestToStack,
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

it.each([null, 42])('links a native child with parent stack %s', stack => {
  const calls = [];
  const github = (_, args, opts) => {
    if (args[0] === 'pr')
      return {
        status: 0,
        stderr: '',
        stdout: JSON.stringify(args[2] === '1' ? root : child),
      };
    if (!opts) return { status: 0, stderr: '', stdout: JSON.stringify(stack) };
    calls.push([args[1], JSON.parse(opts.input).pull_requests]);
    return { status: 0, stderr: '', stdout: '{"number":42}' };
  };
  linkPullRequestToStack(github, '.', 1, 2);
  expect(calls).toEqual([
    [
      `repos/JovieInc/Jovie/stacks${stack ? '/42/add' : ''}`,
      stack ? [2] : [1, 2],
    ],
  ]);
});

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

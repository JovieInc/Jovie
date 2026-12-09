import { describe, expect, it } from 'vitest';
import { evaluateDraftStackPolicy } from '../../invariants/draft-stack-policy.mjs';
import {
  assertStackPublicationAllowed,
  hasNativeStackContract,
  renderNativeStackBlock,
  STACK_HEADING,
  STACK_MAX_DEPTH,
  stackDepth,
  upsertNativeStackBlock,
} from '../pr-stack.mjs';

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
      { number: 1, baseRefName: 'main', headRefName: 'feat/root' },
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

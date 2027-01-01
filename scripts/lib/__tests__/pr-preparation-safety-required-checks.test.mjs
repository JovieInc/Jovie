import { describe, expect, it } from 'vitest';
import { requiredChecksSettledGreen } from '../pr-preparation-safety.mjs';

const checks = () =>
  [
    'PR Ready',
    'Migration Guard',
    'Fork PR Gate',
    'PR Size Guard',
    'check-vercel-function-size',
    'Company guards',
  ].map(name => ({
    __typename: 'CheckRun',
    name,
    status: 'COMPLETED',
    conclusion: 'SUCCESS',
  }));

describe('requiredChecksSettledGreen', () => {
  it('ignores a cancelled optional check when every required check succeeded', () => {
    expect(
      requiredChecksSettledGreen([
        ...checks(),
        {
          __typename: 'CheckRun',
          name: 'Fleet Rules Evidence',
          status: 'COMPLETED',
          conclusion: 'CANCELLED',
        },
      ])
    ).toBe(true);
  });

  it('rejects a cancelled required check when it is the newest attempt', () => {
    const required = checks().map(check =>
      check.name === 'PR Size Guard'
        ? {
            ...check,
            conclusion: 'CANCELLED',
            completedAt: '2026-12-31T19:24:00.000Z',
          }
        : check
    );
    required.push({
      __typename: 'CheckRun',
      name: 'PR Size Guard',
      status: 'COMPLETED',
      conclusion: 'SUCCESS',
      completedAt: '2026-12-31T19:10:00.000Z',
    });
    expect(requiredChecksSettledGreen(required)).toBe(false);
  });

  it('uses completedAt not array order when an older success precedes a newer cancelled run', () => {
    /** @type {Array<Record<string, unknown>>} */
    const rollup = checks().filter(check => check.name !== 'PR Ready');
    rollup.unshift(
      {
        __typename: 'CheckRun',
        name: 'PR Ready',
        status: 'COMPLETED',
        conclusion: 'SUCCESS',
        completedAt: '2026-12-31T19:10:00.000Z',
        startedAt: '2026-12-31T19:05:00.000Z',
      },
      {
        __typename: 'CheckRun',
        name: 'PR Ready',
        status: 'COMPLETED',
        conclusion: 'CANCELLED',
        completedAt: '2026-12-31T19:24:00.000Z',
        startedAt: '2026-12-31T19:20:00.000Z',
      }
    );
    expect(requiredChecksSettledGreen(rollup)).toBe(false);
  });

  it('uses createdAt on StatusContext for the newest required attempt', () => {
    /** @type {Array<Record<string, unknown>>} */
    const rollup = checks().filter(check => check.name !== 'Company guards');
    rollup.push(
      {
        __typename: 'StatusContext',
        context: 'Company guards',
        state: 'SUCCESS',
        createdAt: '2026-12-31T19:10:00.000Z',
      },
      {
        __typename: 'StatusContext',
        context: 'Company guards',
        state: 'FAILURE',
        createdAt: '2026-12-31T19:30:00.000Z',
      }
    );
    expect(requiredChecksSettledGreen(rollup)).toBe(false);
  });
});

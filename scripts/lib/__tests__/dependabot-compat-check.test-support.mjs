import { expect, it } from 'vitest';
import { classifyDependabotEventPayload } from '../../dependabot-update-policy.mjs';

const major = 'version-update:semver-major';
const minor = 'version-update:semver-minor';
const pullRequest = {
  user: { login: 'dependabot[bot]' },
  base: { ref: 'main' },
  state: 'open',
  draft: false,
  labels: [{ name: 'compat-check' }],
};
const labelEvent = {
  action: 'labeled',
  label: { name: 'compat-check' },
  pull_request: pullRequest,
};

function classify(event = labelEvent, updateType = major, previousMajor = 0) {
  return classifyDependabotEventPayload(event, {
    DEPENDABOT_UPDATE_TYPE: updateType,
    DEPENDABOT_UPDATED_DEPENDENCIES_JSON: JSON.stringify([
      {
        updateType,
        prevVersion: `${previousMajor}.5.5`,
        newVersion:
          updateType === major
            ? `${previousMajor + 1}.0.0`
            : `${previousMajor}.7.2`,
      },
    ]),
  });
}

export function registerCompatCheckTests() {
  it.each([major, minor])('recognizes the label event for %s', updateType => {
    expect(classify(labelEvent, updateType)).toMatchObject({
      decision: 'compat-check',
      reason: 'compatibility-review-requested',
    });
  });

  it.each([
    ['a synchronization', { action: 'synchronize' }],
    ['an unrelated label event', { label: { name: 'dependencies' } }],
    [
      'a missing compat-check label',
      { pull_request: { ...pullRequest, labels: [] } },
    ],
    ['a closed PR', { pull_request: { ...pullRequest, state: 'closed' } }],
    ['a draft PR', { pull_request: { ...pullRequest, draft: true } }],
    [
      'a durable hold',
      {
        pull_request: {
          ...pullRequest,
          labels: [...pullRequest.labels, { name: 'hold' }],
        },
      },
    ],
  ])('skips intake for %s', (_name, overrides) => {
    expect(classify({ ...labelEvent, ...overrides }).decision).not.toBe(
      'compat-check'
    );
  });

  it('holds pre-1.0 minors on synchronization', () => {
    expect(
      classify({ ...labelEvent, action: 'synchronize' }, minor)
    ).toMatchObject({
      decision: 'noop',
      reason: 'pre-1x-minor-requires-review',
    });
  });

  it('keeps stable minors on the safe-update path', () => {
    expect(classify(labelEvent, minor, 1).decision).toBe('queue');
  });

  it('requires version evidence for pre-1.0 minors', () => {
    expect(
      classifyDependabotEventPayload(labelEvent, {
        DEPENDABOT_UPDATE_TYPE: minor,
      })
    ).toMatchObject({
      decision: 'noop',
      reason: 'minor-version-evidence-unavailable',
    });
  });
}

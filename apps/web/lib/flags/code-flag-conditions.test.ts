import { describe, expect, it } from 'vitest';
import { CODE_FLAG_CONDITIONS } from './code-flag-conditions';
import { CODE_FLAGS, type CodeFlagName } from './code-flags';

const flagNames = Object.keys(CODE_FLAGS) as CodeFlagName[];

describe('code flag conditions', () => {
  it('records a condition entry for every code flag and nothing else', () => {
    expect(Object.keys(CODE_FLAG_CONDITIONS).sort()).toEqual(
      [...flagNames].sort()
    );
  });

  it('gives every flag a capability and a live description', () => {
    for (const name of flagNames) {
      const condition = CODE_FLAG_CONDITIONS[name];
      expect(condition.capability.trim().length).toBeGreaterThan(0);
      expect(condition.live.trim().length).toBeGreaterThan(0);
    }
  });

  it('records either a single-sentence condition or an explicit null', () => {
    for (const name of flagNames) {
      const { waitingOn } = CODE_FLAG_CONDITIONS[name];
      if (waitingOn === null) continue;
      expect(waitingOn.trim().length).toBeGreaterThan(0);
      expect(waitingOn.trim()).toMatch(/\.$/);
      // One line, not a paragraph: the register renders it under one bullet.
      expect(waitingOn.trim().split('\n')).toHaveLength(1);
    }
  });

  it('never leaves a default-off flag without a recorded or explicit condition', () => {
    const offByDefault = flagNames.filter(name =>
      CODE_FLAG_CONDITIONS[name].liveWhen === 'on' ? !CODE_FLAGS[name] : false
    );
    expect(offByDefault.length).toBeGreaterThan(0);
    for (const name of offByDefault) {
      const { waitingOn } = CODE_FLAG_CONDITIONS[name];
      expect(waitingOn === null || waitingOn.trim().length > 0).toBe(true);
    }
    // Missing conditions are allowed but visible: they surface as the explicit
    // "no condition recorded" line rather than invented prose.
    expect(
      offByDefault.filter(name => CODE_FLAG_CONDITIONS[name].waitingOn === null)
    ).toEqual([
      'MUSIC_RESOLVER_PROVIDER_LINKS',
      'MUSIC_RESOLVER_RELEASE_FACTS',
    ]);
  });

  it('treats the public signup kill switch as live when it is off', () => {
    expect(CODE_FLAGS.PUBLIC_SIGNUP_CLOSED).toBe(false);
    expect(CODE_FLAG_CONDITIONS.PUBLIC_SIGNUP_CLOSED.liveWhen).toBe('off');
  });
});

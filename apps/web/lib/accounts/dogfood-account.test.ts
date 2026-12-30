// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { FOUNDER_EMAIL_DOMAIN } from '@/lib/utils/email';
import { newDogfoodWalkEmail } from './dogfood-account';

const now = new Date('2026-11-20T12:00:00Z');
const at = (local: string) => `${local}@${FOUNDER_EMAIL_DOMAIN}`;

describe('newDogfoodWalkEmail', () => {
  it('mints a unique ephemeral dogfood address per walk', () => {
    const a = newDogfoodWalkEmail(undefined, now);
    const b = newDogfoodWalkEmail(undefined, now);
    expect(a).not.toBe(b);
    expect(a).toMatch(
      new RegExp(
        `^t\\+dogfood-tmp-20261120-[0-9a-f]{10}@${FOUNDER_EMAIL_DOMAIN.replace('.', '\\.')}$`
      )
    );
  });

  it('uses a given walk id and rejects unsafe ones', () => {
    expect(newDogfoodWalkEmail('walk-2026-11-09')).toBe(
      at('t+dogfood-tmp-walk-2026-11-09')
    );
    for (const bad of ['', 'a b', 'x@evil.com', 'a+b', `${'a'.repeat(37)}`]) {
      expect(() => newDogfoodWalkEmail(bad)).toThrow(TypeError);
    }
  });
});

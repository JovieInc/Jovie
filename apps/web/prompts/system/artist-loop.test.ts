import { describe, expect, it } from 'vitest';
import { lintVoice } from '@/lib/chat/voice-lint';
import { LAST_CHECK_SECTION } from './artist-loop';

const examples = LAST_CHECK_SECTION.split('\n')
  .filter(line => line.startsWith('- "'))
  .map(line => line.split(' -> ')[1] ?? '');

describe('chat prompt examples', () => {
  it('shows several example replies', () => {
    expect(examples.length).toBeGreaterThanOrEqual(5);
  });

  it.each(examples)('passes the voice lint it teaches: %s', example => {
    expect(lintVoice(example).violations).toEqual([]);
  });
});

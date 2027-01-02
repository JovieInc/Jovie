import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { denyAudienceEffect } from './audience-effect-policy';

/**
 * While audience delivery is denied, no page may promise a fan an email or a
 * text. The words on the page follow the same switch the sender reads, so
 * turning delivery on is the only thing that allows the promise back.
 *
 * `KNOWN` holds the copy that existed when this check began. It may only
 * shrink: fix the copy and delete the line, never add one.
 */
const WEB_ROOT = path.resolve(__dirname, '../..');
const SCOPES = ['app', 'components', 'data', 'lib'];
const SKIPPED = /\.(test|spec|stories)\.tsx?$|\/__tests__\/|\.d\.ts$|\.gen\./u;

const CHANNEL = '(?:e-?mails?|texts?|sms|inbox)';
const NEWS =
  '(?:new music|new songs?|new releases?|music is out|releases something|(?:a |the )?release goes live|every song)';
const PROMISES = [
  // "A short email each time new music is out", "One email when X releases something new"
  new RegExp(
    `\\b(?:a|an|one)\\s(?:short\\s)?${CHANNEL}\\b[^'"\`\\n]{0,40}\\b(?:when|each time|whenever)\\b[^'"\`\\n]{0,60}${NEWS}`,
    'iu'
  ),
  // "You'll get a text when new music launches", "Fans get notified the moment a release goes live"
  new RegExp(
    `\\b(?:get notified|notify you|(?:e-?mail|text) you|get an? (?:short )?${CHANNEL})\\b[^'"\`\\n]{0,50}${NEWS}`,
    'iu'
  ),
  // "Every song hits their inbox automatically"
  new RegExp(`${NEWS}[^'"\`\\n]{0,40}\\binbox\\b`, 'iu'),
];

const KNOWN: Readonly<Record<string, number>> = {
  'components/features/home/home-page-content.ts': 2,
  'lib/dsp-enrichment/types.ts': 2,
};

function promises(source: string): string[] {
  return source
    .split('\n')
    .filter(line => !/^\s*(?:\/\/|\/?\*)/u.test(line))
    .filter(line => PROMISES.some(pattern => pattern.test(line)));
}

function scan(): Record<string, number> {
  const files = execFileSync('git', ['ls-files', '-z', ...SCOPES], {
    cwd: WEB_ROOT,
    maxBuffer: 1 << 28,
  })
    .toString()
    .split('\0')
    .filter(file => /\.tsx?$/u.test(file) && !SKIPPED.test(file));
  const found: Record<string, number> = {};
  for (const file of files) {
    let source: string;
    try {
      source = readFileSync(path.join(WEB_ROOT, file), 'utf8');
    } catch {
      continue; // Deleted in the working tree but still tracked.
    }
    const count = promises(source).length;
    if (count > 0) found[file] = count;
  }
  return found;
}

describe('fan copy follows the delivery switch', () => {
  it.each([
    'A short email when new music is out.',
    'One short email each time new music is out.',
    'One email when Ivo releases something new.',
    "You'll get a text when new music launches",
    'Fans get notified the moment a release goes live.',
    'Every song hits their inbox automatically.',
  ])('catches %s', text => {
    expect(promises(`const body = '${text}';`)).toHaveLength(1);
  });

  it.each([
    'Join the artist’s list for new music.',
    'You’re on the artist’s list for new music.',
    'Open the link we sent to your email to turn on alerts.',
  ])('allows %s', text => {
    expect(promises(`const body = '${text}';`)).toHaveLength(0);
  });

  it('promises no email or text while delivery is denied', () => {
    if (denyAudienceEffect('audience.email.send').dispatchAllowed) return;
    expect(
      scan(),
      'A page promises fans a message Jovie does not send. Say they join the list, or turn delivery on first (JOV-9887).'
    ).toEqual(KNOWN);
  }, 30_000);
});

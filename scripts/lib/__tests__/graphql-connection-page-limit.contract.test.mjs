import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// GitHub GraphQL rejects any connection page above 100 records. A literal
// `first:111` in Merge Queue Green Enroll's jump ledger failed every jump
// candidate and stalled the merge queue for 12 hours (2026-12-19/20).
const GITHUB_PAGE_LIMIT = 100;
const PAGE_ARG = /\b(?:first|last)\s*:\s*(\d+)/g;

function oversizedPages(source) {
  return [...source.matchAll(PAGE_ARG)]
    .map(match => Number(match[1]))
    .filter(size => size > GITHUB_PAGE_LIMIT);
}

function trackedSources() {
  return execFileSync(
    'git',
    [
      'ls-files',
      '.github/workflows/*.yml',
      '.github/workflows/*.yaml',
      '.github/actions/**',
      '.github/scripts/**',
    ],
    { encoding: 'utf8' }
  )
    .split('\n')
    .filter(Boolean);
}

it('flags GraphQL connection pages above the GitHub limit', () => {
  expect(oversizedPages('recent: history(first:111){ nodes{ oid } }')).toEqual([
    111,
  ]);
  expect(oversizedPages('entries(first: 100, after: $after)')).toEqual([]);
  expect(oversizedPages('commits(last:1)')).toEqual([]);
});

it('keeps every workflow GraphQL page within the GitHub limit', () => {
  const offenders = trackedSources().flatMap(file => {
    const sizes = oversizedPages(readFileSync(file, 'utf8'));
    return sizes.length ? [`${file}: ${sizes.join(', ')}`] : [];
  });
  expect(offenders).toEqual([]);
});

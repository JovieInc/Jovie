import { expect, it } from 'vitest';
import { stageHomeFiles, takeHomeFiles } from './home-attachments';

it('hands selected files to Chat once and only on the same profile', () => {
  const file = new File(['notes'], 'notes.txt');
  stageHomeFiles('a', [file]);
  expect(takeHomeFiles('b')).toEqual([]);
  expect(takeHomeFiles('a')).toEqual([file]);
  expect(takeHomeFiles('a')).toEqual([]);
});

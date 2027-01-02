import { writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * A global Git config for a throwaway repository, for `GIT_CONFIG_GLOBAL`.
 * Git 2.55 leaves upkeep running after a commit, push or receive; it can still
 * be writing `.git/objects` when the test removes the folder (ENOTEMPTY).
 * @param {string} root folder the test owns
 */
export function quietGitConfig(root) {
  const file = path.join(root, 'gitconfig');
  writeFileSync(
    file,
    `[user]
email = fixture@example.invalid
name = Fixture
[maintenance]
auto = false
[gc]
auto = 0
[receive]
autogc = false
`
  );
  return file;
}

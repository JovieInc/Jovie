import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Keep this focused on admission code. Comparisons fulfilling these contracts
// can be documented inline or in the audited inventory.
const pipeline =
  /(?:^\.github\/(?:actions|scripts|workflows)\/|^scripts\/).*(?:release|deploy|staging|production|lineage|fleet|screenshot|proof|changelog|stamp|certif|provenance|publish).*\.(?:[cm]?[jt]s|sh|py|ya?ml)$/i;
const movingHead = String.raw`(?:current[_\.]?(?:main(?:_?sha)?|head(?:_?sha)?|sha)|main[_\.]?(?:sha|head)|boundary_?sha|final_?main_?sha)`;
const subject = String.raw`(?:sha|head|revision|artifact_?id)`;
const equality = String.raw`(?:===?|!==?|-eq|-ne)`;
const comparison = new RegExp(
  `(?:${movingHead}\\b[^;]{0,25}${equality}[^;]{0,28}${subject}|${subject}[^;]{0,25}${equality}[^;]{0,28}${movingHead}\\b)`,
  'i'
);
const declaration =
  /(?:#|\/\/)\s*lineage-semantic:\s*(?:exact-artifact|forward-only|exact-generation|supersession-aware)\b/;

export function scanLineageComparisons(path, source) {
  if (!pipeline.test(path) || /(?:\.test\.|\/tests\/)/.test(path)) return [];
  const lines = source.split('\n');
  return lines.flatMap((line, index) => {
    const code = line.trim();
    if (
      code.startsWith('#') ||
      code.startsWith('//') ||
      code.startsWith('*') ||
      /\btypeof\b/.test(code) ||
      !comparison.test(code.replace(/(\[[^\]]*) = /g, '$1 == ')) ||
      [line, lines[index - 1], lines[index - 2]].some(text =>
        declaration.test(text ?? '')
      )
    )
      return [];
    return [{ path, line: index + 1, code }];
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const inventory = new Map(
    readFileSync(new URL('./lineage-comparisons.tsv', import.meta.url), 'utf8')
      .trim()
      .split('\n')
      .slice(1)
      .map(row => {
        const [path, semantic, code] = row.split('\t');
        if (
          ![
            'exact-artifact',
            'forward-only',
            'exact-generation',
            'supersession-aware',
          ].includes(semantic) ||
          !code
        ) {
          throw new Error(`Malformed lineage comparison inventory row: ${row}`);
        }
        return [`${path}\t${code}`, semantic];
      })
  );
  const files = execFileSync('git', ['ls-files', '-z', '.github', 'scripts'], {
    encoding: 'utf8',
  }).split('\0');
  for (const path of files.filter(path => pipeline.test(path))) {
    for (const match of scanLineageComparisons(
      path,
      readFileSync(path, 'utf8')
    )) {
      if (inventory.has(`${path}\t${match.code}`)) continue;
      console.error(
        `${path}:${match.line}: Declare lineage-semantic for ${match.code}`
      );
      process.exitCode = 1;
    }
  }
}

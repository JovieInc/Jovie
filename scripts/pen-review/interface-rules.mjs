import { readFileSync } from 'node:fs';

const tableUrl = new URL(
  '../../docs/design-system/interface-rules.md',
  import.meta.url
);
const statuses = new Set(['covered', 'new', 'skipped']);

export function parseInterfaceRules(markdown) {
  const lines = markdown.split('\n');
  const header = lines.findIndex(line =>
    /^\|\s*ID\s*\|\s*Status\s*\|\s*Owner or reason\s*\|\s*Rule\s*\|$/.test(line)
  );
  if (header < 0) throw new Error('Missing interface rules table');
  const ids = new Set();
  const rules = [];
  for (const line of lines.slice(header + 2)) {
    if (!line.startsWith('|')) break;
    const cells = line
      .trim()
      .split('|')
      .slice(1, -1)
      .map(cell => cell.trim());
    const [id, status, owner, rule] = cells;
    if (
      cells.length !== 4 ||
      !/^[a-z]+(?:-[a-z]+)+$/.test(id) ||
      ids.has(id) ||
      !statuses.has(status) ||
      !owner ||
      !rule
    ) {
      throw new Error('Invalid interface rule row: ' + line);
    }
    ids.add(id);
    rules.push({ id, status, owner, rule });
  }
  if (!rules.length) throw new Error('Empty interface rules table');
  return rules;
}

export function readInterfaceRules() {
  return parseInterfaceRules(readFileSync(tableUrl, 'utf8'));
}

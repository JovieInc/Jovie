import { readFileSync } from 'node:fs';
import { isOutcome } from './first-attempt.mjs';

const impact = { money: 5, outbound: 4, core: 5, design: 5, general: 1 };
const weekly = {
  'auth-console-sync': 'core',
  copywriting: 'outbound',
  'make-it-feel-better': 'design',
  'throughput-diagnosis': 'general',
};

export function coveredSkills(catalog, cases, supplements) {
  if (!catalog.length) throw new Error('Empty skill catalog');
  const byName = new Map(cases.map(entry => [entry.skill, entry.tasks]));
  return catalog.map(({ name, paths }) => {
    const [category = weekly[name] ?? 'general', prompt, ...patterns] =
      supplements[name] ?? [];
    const tasks = [...(byName.get(name) ?? [])];
    if (prompt !== undefined) {
      tasks.push({
        id: 'release',
        prompt,
        expect: patterns.map(regex => ({ regex })),
      });
    }
    if (!Object.hasOwn(impact, category) || !tasks.length)
      throw new Error(`${name}: missing behavioral eval`);
    for (const task of tasks) {
      const rules = task.expect?.filter(rule => !('skillInvoked' in rule));
      if (!task.id || !task.prompt?.trim() || !rules?.length)
        throw new Error(`${name}: incomplete task`);
      for (const rule of rules) {
        const [kind, value] = Object.entries(rule)[0];
        if (
          Object.keys(rule).length !== 1 ||
          (!['includes', 'excludes', 'regex'].includes(kind) &&
            !(kind === 'outcome' && isOutcome(value))) ||
          typeof value !== 'string' ||
          !value.trim() ||
          (kind === 'regex' && new RegExp(value, 'i').test(''))
        )
          throw new Error(`${name}: invalid expectation`);
      }
    }
    return { name, path: paths[0], category, impact: impact[category], tasks };
  });
}

export function releaseCases() {
  return JSON.parse(
    readFileSync(new URL('./release-cases.json', import.meta.url), 'utf8')
  );
}

/** Guard id parsing shared by gate-weakening-detector (keeps main module under size ceiling). */
const removedNames = (before, after) =>
  before.filter(name => !new Set(after).has(name));

export const productGuardContextFrom = (files, path) => {
  const row = (files ?? []).find(file => file.path === path);
  return { before: row?.before ?? null, after: row?.after ?? null };
};

export const guardIdsFromLaneSource = (text, textOf) => {
  if (text == null) return [];
  const body = textOf(text);
  const start = body.indexOf('export const SOURCE_GUARDS');
  const end = body.indexOf('export function selectSourceGuards');
  if (start < 0 || end < start) return [];
  return [...body.slice(start, end).matchAll(/id:\s*['"]([^'"]+)['"]/g)].map(
    match => match[1]
  );
};

export const guardIdsFromProductSource = (text, textOf) => {
  if (text == null) return [];
  return [...textOf(text).matchAll(/id:\s*['"]([^'"]+)['"]/g)].map(
    match => match[1]
  );
};

export const unionLaneAndProductGuardIds = (ciText, productText, textOf) => [
  ...new Set([
    ...guardIdsFromLaneSource(ciText, textOf),
    ...guardIdsFromProductSource(productText, textOf),
  ]),
];

export const removedSourceGuardIds = (file, productGuardContext, textOf) =>
  removedNames(
    unionLaneAndProductGuardIds(
      file.before,
      productGuardContext.before,
      textOf
    ),
    unionLaneAndProductGuardIds(file.after, productGuardContext.after, textOf)
  );

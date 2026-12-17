function normalize(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .replace(/[.:。]+$/u, '');
}

export function restatesLabel(label, helper) {
  const name = normalize(label);
  const line = normalize(helper);
  return (
    Boolean(name) &&
    (name === line ||
      line.replace(
        /^(?:enter|choose|select|add|edit|set) (?:your |the )?/u,
        ''
      ) === name)
  );
}

export function deletionCandidates({ nodes }) {
  const groups = new Map();
  for (const n of nodes) {
    if (
      !n.p ||
      n.t !== 'text' ||
      typeof n.tx !== 'string' ||
      !n.tx.trim() ||
      n.op === 0
    )
      continue;
    if (!groups.has(n.p)) groups.set(n.p, []);
    groups.get(n.p).push(n);
  }
  const findings = [];
  for (const group of groups.values()) {
    const headings = group.filter(n => /^(title|heading)$/i.test(n.nm));
    const labels = headings.length
      ? headings
      : group.filter(n => /^label$/i.test(n.nm));
    if (labels.length !== 1) continue;
    const label = labels[0].tx;
    for (const node of group) {
      if (
        node.inherited ||
        !node.id ||
        !/^(helper(?: text)?|hint|description|subtitle|badge|label)$/i.test(
          node.nm
        ) ||
        node === labels[0]
      )
        continue;
      const duplicate = restatesLabel(label, node.tx);
      if (
        !duplicate &&
        !/^(it['’]s that simple|easy as that)[!.]?$/i.test(node.tx.trim())
      )
        continue;
      const element = `${node.nm} "${node.tx}" (${node.id})`;
      findings.push({
        element,
        issue: duplicate
          ? `${element} repeats "${label}" without adding information.`
          : `${element} adds reassurance, not a constraint or next step under "${label}".`,
        fix: 'Delete only this element. Do not rewrite or replace it.',
        material: true,
        key: `delete:${node.id}`,
      });
    }
  }
  return findings;
}

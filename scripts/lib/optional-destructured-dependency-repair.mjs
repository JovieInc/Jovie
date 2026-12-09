/**
 * Missing-property diagnostics establish the static requirement only. Check the
 * callee's runtime contract before making a destructured binding optional.
 * @param {readonly string[]} diagnosticLines
 */
export function optionalDestructuredDependencyRepair(diagnosticLines) {
  for (const diagnostic of diagnosticLines) {
    if (
      !/^.+\.(?:mjs|cjs|js)\(\d+,\d+\): error TS2345: Argument of type '\{[^\n]*\}' is not assignable to parameter of type '\{/.test(
        diagnostic
      )
    ) {
      continue;
    }
    const missing =
      /^ {2}Property '([\w$]+)' is missing in type .* but required in type /m.exec(
        diagnostic
      );
    if (missing) {
      const [, property] = missing;
      return (
        `TS2345 missing '${property}': inspect the callee's destructured parameter. ` +
        `If '${property}' is inferred and the callee already handles its absence, ` +
        `give the binding an explicit default (${property} = undefined) to make it optional. ` +
        'If the callee requires it, supply the dependency at the call site. ' +
        'If inference needs a concrete dependency type, declare the property optional with JSDoc and preserve its value type. ' +
        'Rerun the typecheck without growing the baseline.'
      );
    }
  }
  return null;
}

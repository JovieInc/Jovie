import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { evaluateProductLaneResults } from './product-lane-classifier.mjs';

export function assertProductLaneProvenance(intake, results) {
  for (const [field, pattern] of Object.entries({
    sha: /^[0-9a-f]{40}$/,
    runId: /^[1-9][0-9]*$/,
    runAttempt: /^[1-9][0-9]*$/,
  })) {
    const expected = results?.[field];
    const actual = intake?.[field];
    if (typeof expected !== 'string' || !pattern.test(expected)) {
      throw new Error(`Invalid product-lane results provenance: ${field}`);
    }
    if (typeof actual !== 'string' || !pattern.test(actual)) {
      throw new Error(`Invalid product-lane intake provenance: ${field}`);
    }
    if (actual !== expected) {
      throw new Error(`Product-lane provenance mismatch: ${field}`);
    }
  }
}

function finalizeProductLanes() {
  const [receiptPath, resultsPath, jsonPath, summaryPath] =
    process.argv.slice(2);
  if (![receiptPath, resultsPath, jsonPath, summaryPath].every(Boolean)) {
    throw new Error(
      'Usage: product-lane-finalize <receipt> <results> <json> <summary>'
    );
  }

  const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
  const results = JSON.parse(readFileSync(resultsPath, 'utf8'));
  const provenance = results?.provenance;
  // PR Ready rerun alone joins the intake of the attempt that classified it.
  const intakeAttempt =
    process.env.INTAKE_RUN_ATTEMPT || provenance?.runAttempt;
  assertProductLaneProvenance(receipt?.provenance, {
    ...provenance,
    runAttempt: intakeAttempt,
  });
  if (!(Number(intakeAttempt) <= Number(provenance?.runAttempt))) {
    throw new Error('Product-lane intake is newer than this run attempt');
  }
  const evaluation = evaluateProductLaneResults(receipt, results.lanes);
  const finalReceipt = {
    ...receipt,
    provenance: { ...receipt.provenance, runAttempt: provenance.runAttempt },
    actualResults: results,
    ...evaluation,
  };
  writeFileSync(jsonPath, `${JSON.stringify(finalReceipt, null, 2)}\n`);
  writeFileSync(
    summaryPath,
    [
      '### Final product-lane receipt',
      '',
      `- SHA: \`${receipt.provenance.sha}\``,
      `- Selected lanes: ${receipt.selectedLanes.join(', ') || 'none'}`,
      `- Independently shippable products: ${evaluation.independentlyShippableProducts.join(', ') || 'none'}`,
      `- Aggregate admission: ${evaluation.aggregatePassed ? 'passed' : 'failed'}`,
      `- Receipt artifact: \`${results.receiptArtifact}\``,
      '',
      '| Lane | Selected | Passed | Exact results |',
      '| --- | --- | --- | --- |',
      ...Object.entries(evaluation.admissions).map(
        ([lane, admission]) =>
          `| ${lane} | ${admission.selected} | ${admission.passed} | ${admission.results.join(', ') || 'none'} |`
      ),
      '',
    ].join('\n')
  );
  if (!evaluation.aggregatePassed) process.exitCode = 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  finalizeProductLanes();
}

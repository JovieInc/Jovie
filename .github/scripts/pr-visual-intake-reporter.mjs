import { readFileSync, writeFileSync } from 'node:fs';
import MatrixOutcomesReporter from '../../apps/web/tests/e2e/reporters/matrix-outcomes.mjs';

/** CLI adapter for the existing outcome-only reporter; diagnostics stay in guarded logs. */
export default class IntakeOutcomesReporter extends MatrixOutcomesReporter {
  errorCount = 0;

  constructor({ outputFile = process.env.PLAYWRIGHT_JSON_OUTPUT_FILE } = {}) {
    if (!outputFile)
      throw new Error('Intake outcomes require an explicit report path.');
    super({ outputFile });
  }

  onError() {
    this.errorCount += 1;
  }

  /** @param {{status: 'passed' | 'failed' | 'timedout' | 'interrupted'}} [result] */
  onEnd(result = { status: 'interrupted' }) {
    super.onEnd();
    const report = JSON.parse(readFileSync(this.outputFile, 'utf8'));
    writeFileSync(
      this.outputFile,
      JSON.stringify({
        ...report,
        status: result.status,
        errorCount: this.errorCount,
      })
    );
  }
}

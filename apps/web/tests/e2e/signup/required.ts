import type { Reporter, Suite } from '@playwright/test/reporter';

// A disabled project, empty selection, expected failure or runtime skip must
// never look like a green journey in the queue.
export default class RequiredSignup implements Reporter {
  private suite?: Suite;
  onBegin(_: unknown, suite: Suite) {
    this.suite = suite;
  }
  onEnd() {
    if (process.argv.includes('--list')) return;
    const cases = this.suite?.allTests() ?? [];
    if (
      cases.length === 0 ||
      cases.some(
        t =>
          t.expectedStatus !== 'passed' ||
          t.results.length !== 1 ||
          t.results[0].status !== 'passed'
      )
    ) {
      console.error(
        'Every selected signup case must pass on its first attempt'
      );
      return { status: 'failed' as const };
    }
  }
}

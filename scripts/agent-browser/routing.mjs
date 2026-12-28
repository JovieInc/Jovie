const proven = new Set(
  `account-menu-placement account-surface agent-status anchored-rail-icons audience-table canonical-sidebar chat-composer-streaming chat-composer-typing chat-history-switcher chat-tooltip-rail control-height desktop-update-control desktop-update-modal destructive-button download-visual dsp-admission entity-identity filter-focus flat-sidebar home-survey-scroll icon-metrics input marketing-faq marketing-h1 menu-geometry mobile-shell-swipe onboarding-recovery outbound-rail-readiness overlay-collisions ovie-privacy-boundary presence-removal presence-workspace profile-claim-name profile-portrait-caption profiles-menu-overlap rendered-rules right-rail-push scoped-actions scoped-theme separator sheet shell-parity sidebar-column sidebar-dock-card sidebar-dock sidebar-history sidebar-navigation sidebar-shortcut-reveal skeleton spotify-connect status-copy whats-new work-inspector-actions`
    .split(' ')
    .map(name => `storybook-${name}.spec.ts`)
);

export function plan(files, requested) {
  const selected = requested.length ? [...new Set(requested)] : files;
  if (!selected.length || selected.some(file => !files.includes(file))) {
    throw new Error('Expected Storybook spec filenames');
  }
  return {
    early: selected.filter(file => proven.has(file)),
    direct: selected.filter(file => !proven.has(file)),
  };
}

export function retry(files, result, code) {
  const reasons = new Map();
  if ([0, 1].includes(code)) {
    for (const file of files) {
      const suites = result.suites.filter(suite => suite.file === file);
      const tests = [];
      function visit(suite) {
        for (const spec of suite.specs) tests.push(...spec.tests);
        for (const child of suite.suites ?? []) visit(child);
      }
      for (const suite of suites) visit(suite);
      const failed =
        tests.find(test =>
          ['failed', 'timedOut'].includes(test.results.at(-1)?.status)
        ) ??
        tests.find(
          test =>
            test.status !== 'expected' ||
            test.results.at(-1)?.status !== 'passed'
        );
      if (!tests.length) reasons.set(file, 'missing');
      else if (failed)
        reasons.set(file, failed.results.at(-1)?.status ?? 'incomplete');
    }
    if (!result.errors.length && (!code || reasons.size)) return reasons;
    for (const file of files)
      if (!reasons.has(file)) reasons.set(file, 'runner-error');
    return reasons;
  }
  return new Map(files.map(file => [file, 'runner-error']));
}

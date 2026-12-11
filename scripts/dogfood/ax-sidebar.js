#!/usr/bin/env node
/**
 * macOS Accessibility tree dump for the Jovie/Ovie sidebar rail (JOV-17154).
 * Run on Tim's Mac against the live Electron window; paste output in the PR.
 *
 * Usage (on macOS): osascript -l JavaScript scripts/dogfood/ax-sidebar.js
 */
console.error(
  'ax-sidebar.js is a macOS-only osascript helper. Copy to ~/mac-verify/ax.js on the Mac and run with osascript -l JavaScript.'
);
process.exit(1);

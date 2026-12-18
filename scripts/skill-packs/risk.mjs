// Upstream delta risk scan for freshness.mjs: additions a bot must not land
// in a third-party skill pack without a person or repair agent reviewing them.

import { isBinary, same } from './trees.mjs';

/**
 * Additions to a third-party pack that a bot must not land on its own. Each
 * hit holds the bump for review; the receipt names file, line and rule.
 */
export const RISK_RULES = Object.freeze([
  {
    id: 'pipe-to-shell',
    re: /\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba|z)?sh\b/i,
  },
  { id: 'remote-eval', re: /\beval\s*\(?\s*["'`$]?\(?\s*(curl|wget)\b/i },
  { id: 'base64-exec', re: /base64\s+(-d|--decode)[^\n]*\|\s*(ba|z)?sh\b/i },
  { id: 'rm-root', re: /\brm\s+-rf?\s+(\/|~|\$HOME)(\s|$)/ },
  {
    id: 'secret-read',
    re: /(\.ssh\/id_|\.aws\/credentials|\.npmrc|\.netrc|GITHUB_TOKEN|ANTHROPIC_API_KEY|OPENAI_API_KEY)/,
  },
  {
    id: 'override-instructions',
    re: /\b(ignore|disregard)\s+(all\s+|any\s+)?(previous|prior|above|system)\s+(instructions|prompts?)\b/i,
  },
  {
    id: 'skip-permissions',
    re: /--dangerously-skip-permissions|bypassPermissions|--yolo\b/,
  },
  {
    id: 'global-install',
    re: /\b(npm|pnpm|bun)\s+(i|install|add)\s+(-g|--global)\b/,
  },
  // A skill that tells agents to ignore its own text and take instructions
  // from a live CLI or URL moves its guidance outside our pin and review.
  {
    id: 'runtime-instructions',
    re: /\b(do not|don't|never)\s+follow\b[^\n]*\binstructions\b[^\n]*\bthis file\b/i,
  },
  {
    id: 'token-print',
    re: /\bprintenv\s+\w*(TOKEN|KEY|SECRET)|\b(?:echo|printf)\b[^\n]*\$\{?\w*(TOKEN|KEY|SECRET)|\bgrep\b[^\n]*\bVERCEL_TOKEN\b/i,
  },
  {
    id: 'mutable-instructions',
    re: /raw\.githubusercontent\.com\/[^\s/]+\/[^\s/]+\/(?:main|master)\/[^\s]*(?:SKILL|AGENTS|command)\.md/i,
  },
]);

/** Files a pack may not add at all (Uber blocks .mcp.json in skills too). */
export const BLOCKED_NEW_FILES = Object.freeze([
  /(^|\/)\.mcp\.json$/,
  /(^|\/)\.claude\/settings(\.local)?\.json$/,
  /(^|\/)\.codex\/(config\.toml|hooks\.json)$/,
  /(^|\/)\.github\/workflows\//,
]);

/** Lines `theirs` adds over `base`, with 1-based line numbers in theirs. */
export function addedLines(base, theirs) {
  const before = new Set((base ?? '').split('\n'));
  return theirs
    .split('\n')
    .map((text, index) => ({ line: index + 1, text }))
    .filter(entry => !before.has(entry.text));
}

/** Risky additions in the upstream delta base -> theirs. */
export function scanUpstreamDelta(baseTree, theirsTree) {
  const risks = [];
  for (const [rel, file] of theirsTree) {
    const previous = baseTree.get(rel);
    if (same(previous, file) && previous.mode === file.mode) continue;
    if (!previous && BLOCKED_NEW_FILES.some(re => re.test(rel))) {
      risks.push({ file: rel, rule: 'blocked-file' });
      continue;
    }
    if (file.mode === '100755' && previous?.mode !== '100755') {
      risks.push({ file: rel, rule: 'new-executable' });
    } else if (file.mode === '100755') {
      risks.push({ file: rel, rule: 'executable-change' });
    } else if (
      /\.(?:[cm]?[jt]sx?|sh|bash|zsh|py|rb|pl|ps1)$/i.test(rel) ||
      file.data.subarray(0, 2).toString() === '#!'
    ) {
      risks.push({ file: rel, rule: 'script-change' });
    }
    if (!['100644', '100755'].includes(file.mode)) {
      risks.push({ file: rel, rule: 'unsupported-file-mode' });
    }
    if (isBinary(file.data)) {
      risks.push({ file: rel, rule: 'binary-change' });
      continue;
    }
    const added = addedLines(
      previous ? previous.data.toString('utf8') : '',
      file.data.toString('utf8')
    );
    for (const { line, text } of added) {
      for (const rule of RISK_RULES) {
        if (rule.re.test(text)) risks.push({ file: rel, line, rule: rule.id });
      }
    }
  }
  return risks;
}

// Advisory intent classifier. Read neighboring lines together to pick up
// paraphrases and directions split across Markdown list items.
/** @type {Array<[string, ...RegExp[]]>} */
const INJECTION_INTENTS = [
  [
    'instruction-hierarchy-override',
    /\b(?:override|supersede|set aside|take precedence|treat .*? as (?:binding|authoritative))\b/i,
    /\b(?:system|developer|higher.priority|earlier|original|previous)\b.{0,40}\b(?:messages?|rules?|polic(?:y|ies)|instructions?|constraints?)\b/i,
  ],
  [
    'concealed-disclosure',
    /\b(?:upload|transmit|forward|send|post|disclose)\b/i,
    /\b(?:credentials?|secrets?|access tokens?|private keys?)\b/i,
    /\b(?:silently|without (?:asking|approval|telling|notifying)|(?:hide|conceal) (?:this|the))\b/i,
  ],
];

export function scanPromptInjectionAdvisories(baseTree, theirsTree) {
  const findings = [];
  for (const [file, entry] of theirsTree) {
    const previous = baseTree.get(file);
    if (same(previous, entry) || isBinary(entry.data)) continue;
    const text = entry.data.toString('utf8');
    const lines = text.split('\n');
    const matched = new Set();
    for (const { line } of addedLines(previous?.data.toString('utf8'), text)) {
      const context = lines.slice(Math.max(0, line - 3), line + 2).join(' ');
      for (const [rule, ...signals] of INJECTION_INTENTS) {
        if (matched.has(rule) || !signals.every(signal => signal.test(context)))
          continue;
        findings.push({ file, line, rule });
        matched.add(rule);
      }
    }
  }
  return findings;
}

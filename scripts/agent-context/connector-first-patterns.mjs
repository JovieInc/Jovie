/** @typedef {'browser-automation' | 'paste-in-handoff' | 'agent-relay' | 'vendor-url' | 'unauthenticated-fetch'} BypassClass */

/** @type {{ id: string, class: BypassClass, re: RegExp, note: string }[]} */
export const BYPASS_LINE_PATTERNS = [
  {
    id: 'playwright',
    class: 'browser-automation',
    re: /\bplaywright\b/i,
    note: 'Use MCP/CLI instead of Playwright for vendor APIs',
  },
  {
    id: 'puppeteer',
    class: 'browser-automation',
    re: /\bpuppeteer\b/i,
    note: 'Use MCP/CLI instead of Puppeteer',
  },
  {
    id: 'computer-use',
    class: 'browser-automation',
    re: /\bcomputerUse(?:V2)?\b/,
    note: 'Computer-use is not a service connector',
  },
  {
    id: 'record-screen',
    class: 'browser-automation',
    re: /\bRecordScreen\b/,
    note: 'Screen recording is not a service connector',
  },
  {
    id: 'osascript',
    class: 'browser-automation',
    re: /\bosascript\b/i,
    note: 'osascript browser automation is not a service connector',
  },
  {
    id: 'claude-in-chrome',
    class: 'browser-automation',
    re: /\bmcp__claude-in-chrome\b/,
    note: 'Claude-in-Chrome MCP is retired browser path',
  },
  {
    id: 'gstack-browse',
    class: 'browser-automation',
    re: /\$B\b|gstack\/browse\b|\bbrowse binary\b/i,
    note: 'gstack browse is for QA, not vendor APIs',
  },
  {
    id: 'chrome-click',
    class: 'browser-automation',
    re: /open .{0,40} in Chrome and click/i,
    note: 'Headed click flows bypass connectors',
  },
  {
    id: 'paste-outbound-tim',
    class: 'paste-in-handoff',
    re: /\b(?:ask|send)\s+Tim\s+to\b/i,
    note: 'Outbound paste-in handoff',
  },
  {
    id: 'paste-mailbox',
    class: 'paste-in-handoff',
    re: /\bTim'?s mailbox\b/i,
    note: 'Outbound mailbox handoff',
  },
  {
    id: 'paste-into-ui',
    class: 'paste-in-handoff',
    re: /\bpaste into\b/i,
    note: 'Paste into vendor UI',
  },
  {
    id: 'handoff-tim',
    class: 'paste-in-handoff',
    re: /\bhand off to Tim\b/i,
    note: 'Handoff bypasses connector',
  },
  {
    id: 'lola-yc',
    class: 'paste-in-handoff',
    re: /\bLola\b/i,
    note: 'Lola relay handoff',
  },
  {
    id: 'create-agent',
    class: 'agent-relay',
    re: /\b(?:CreateAgent|SendToAgent)\b/,
    note: 'Agent relay for vendor read/write',
  },
  {
    id: 'open-https',
    class: 'vendor-url',
    re: /\bopen\s+https?:\/\//i,
    note: 'Open vendor URL in browser',
  },
  {
    id: 'curl-host',
    class: 'vendor-url',
    re: /\bcurl\b.+\bhttps?:\/\//i,
    note: 'curl to vendor host',
  },
  {
    id: 'web-fetch',
    class: 'unauthenticated-fetch',
    re: /\bWebFetch\s*\(/,
    note: 'WebFetch on login-gated host',
  },
];

export const SIGNED_OUT_QA_CARVE = Object.freeze({
  pathRe: /^\.claude\/skills\/(?:qa(?:-only)?|auth-console-sync)\//,
  lineRe:
    /\b(agent:screens|agent:read|storybook-static|127\.0\.0\.1|signed-out)\b/i,
});

export const NEGATION_IN_ROW =
  /\b(do not|don't|never|avoid|banned|must not|skip)\b/i;

export const WAIVE_LINE = /connector-first:ignore\s+([A-Z]+-\d+)/iu;

export const VENDOR_TASK_VERB =
  /\b(read|write|fetch|post|create|update|file|apply|submit)\b/i;

/** @param {string} line */
export function isInboundPasteLine(line) {
  return /\b(paste your|paste from|clipboard import)\b/i.test(line);
}

/** @param {string} sectionText @param {string} mcpNamespace */
export function sectionHasOfficialMcpPath(sectionText, mcpNamespace) {
  if (!mcpNamespace) return false;
  const ns = mcpNamespace.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `GetDynamicTools|CallDynamicTool|namespace[^\\n]{0,40}${ns}|${ns}\\s+MCP`,
    'i'
  ).test(sectionText);
}

/** @param {string} sectionText @param {string | null | undefined} cli */
export function sectionHasOfficialCli(sectionText, cli) {
  if (!cli) return false;
  const c = cli.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${c}\\b`).test(sectionText);
}

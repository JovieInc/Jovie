/**
 * Connector-first instruction detector (JOV-18455).
 * RUN_MODE=report (default): exit 0, emit warnings.
 * RUN_MODE=enforce + ratchet armed: exit 1 when findings exceed maxFindings.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  BYPASS_LINE_PATTERNS,
  isInboundPasteLine,
  NEGATION_IN_ROW,
  SIGNED_OUT_QA_CARVE,
  sectionHasOfficialCli,
  sectionHasOfficialMcpPath,
  VENDOR_TASK_VERB,
  WAIVE_LINE,
} from './connector-first-patterns.mjs';
import {
  isActiveService,
  loadServiceConnectorRegistry,
  matchServiceAlias,
} from './service-connectors.mjs';

export const FINDING_SCHEMA = 'jovie.connector-first-finding/v1';
export const METRIC_LOG_PREFIX = 'connector-first-violation/v1';
const scriptDir = dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = resolve(scriptDir, 'connector-first.config.json');
const RATCHET_PATH = resolve(scriptDir, 'connector-first-ratchet.json');

export const SCAN_EXCLUDES = [
  /^docs\/design\//,
  /\.test\./,
  /__tests__/,
  /\.stories\./,
  /fixtures\/connector-first\//,
];

/** @param {string} rel */
export function isScannableRelativePath(rel) {
  if (!rel || SCAN_EXCLUDES.some(re => re.test(rel))) return false;
  if (['AGENTS.md', 'CLAUDE.md', 'GEMINI.md'].includes(rel)) return true;
  if (/^\.cursor\/rules\/.+\.mdc?$/.test(rel)) return true;
  if (/^\.claude\/rules\/.+\.md$/.test(rel)) return true;
  if (/^docs\/agents\/.+\.md$/.test(rel)) return true;
  if (/^docs\/runbooks\/.+\.md$/.test(rel)) return true;
  if (/^\.claude\/skills\/.+\.(md|mdx)$/.test(rel)) return true;
  if (/^scripts\/.+\.(mjs|ts|py)$/.test(rel)) return true;
  return false;
}

/** @param {string} root */
export function listScannableFiles(root = process.cwd()) {
  const out = execFileSync('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return out.split('\0').filter(Boolean).filter(isScannableRelativePath);
}

/**
 * @param {string} text
 * @returns {{ heading: string, startLine: number, lines: string[] }[]}
 */
export function splitMarkdownSections(text) {
  const lines = text.split('\n');
  /** @type {{ heading: string, startLine: number, lines: string[] }[]} */
  const sections = [];
  let current = {
    heading: '',
    startLine: 1,
    lines: /** @type {string[]} */ ([]),
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('## ')) {
      if (current.lines.length || current.heading) sections.push(current);
      current = { heading: line, startLine: i + 1, lines: [line] };
    } else {
      current.lines.push(line);
    }
  }
  sections.push(current);
  return sections;
}

/**
 * @param {string[]} sectionLines
 * @param {number} lineIndex in section lines (0-based)
 */
function rowSpanForLine(sectionLines, lineIndex) {
  const line = sectionLines[lineIndex] ?? '';
  const trimmed = line.trim();
  if (/^[-*]\s/.test(trimmed) || /^\d+\.\s/.test(trimmed)) {
    return sectionLines.slice(lineIndex, lineIndex + 6).join('\n');
  }
  if (trimmed.includes('|')) {
    return line;
  }
  return line;
}

/** @param {import('./service-connectors.mjs').ServiceRow[]} services */
function serviceForSection(heading, sectionText, docPrefix, services) {
  const window = `${heading}\n${docPrefix}\n${sectionText}`.slice(0, 4000);
  const m = matchServiceAlias(window, services);
  return m?.id ?? null;
}

/** @param {string} host */
function hostInRegistry(host, services) {
  for (const row of services) {
    for (const h of row.webHosts ?? []) {
      if (host.includes(h) || h.includes(host)) return row;
    }
  }
  return null;
}

/**
 * @param {string} rel
 * @param {string} text
 * @param {{ services: import('./service-connectors.mjs').ServiceRow[] }} ctx
 */
export function scanFileText(rel, text, ctx) {
  const { services } = ctx;
  const active = services.filter(isActiveService);
  /** @type {import('./connector-first-check.mjs').Finding[]} */
  const findings = [];
  const isMarkdown = /\.mdx?$/.test(rel) || rel.endsWith('.mdc');
  const sections = isMarkdown
    ? splitMarkdownSections(text)
    : [{ heading: '', startLine: 1, lines: text.split('\n') }];

  const docPrefix = text.split('\n').slice(0, 40).join('\n');

  for (const section of sections) {
    const sectionText = section.lines.join('\n');
    const serviceId = serviceForSection(
      section.heading,
      sectionText,
      docPrefix,
      active
    );
    const row = serviceId ? active.find(s => s.id === serviceId) : null;
    const qaSignedOutSection =
      SIGNED_OUT_QA_CARVE.pathRe.test(rel) &&
      SIGNED_OUT_QA_CARVE.lineRe.test(sectionText);

    for (let li = 0; li < section.lines.length; li++) {
      const line = section.lines[li];
      const absLine = section.startLine + li;
      const prev = li > 0 ? section.lines[li - 1] : '';
      const waive = WAIVE_LINE.exec(prev);
      if (waive) continue;

      const rowText = rowSpanForLine(section.lines, li);

      for (const pattern of BYPASS_LINE_PATTERNS) {
        if (pattern.class === 'paste-in-handoff' && isInboundPasteLine(line)) {
          continue;
        }
        if (pattern.class === 'browser-automation' && qaSignedOutSection) {
          continue;
        }
        const match = line.match(pattern.re);
        if (!match) continue;
        if (NEGATION_IN_ROW.test(rowText)) continue;

        if (pattern.class === 'agent-relay') {
          if (!serviceId || !VENDOR_TASK_VERB.test(sectionText)) continue;
        }

        if (
          (pattern.class === 'browser-automation' ||
            pattern.class === 'paste-in-handoff' ||
            pattern.class === 'agent-relay') &&
          !serviceId
        ) {
          if (
            pattern.id === 'lola-yc' &&
            /\b(?:yc|y combinator|apply)\b/i.test(sectionText)
          ) {
            // explicit paste-in relay target
          } else {
            continue;
          }
        }

        let findingService =
          serviceId ??
          (pattern.id === 'lola-yc' ? 'y-combinator' : 'unverified');
        const findingClass = pattern.class;

        if (pattern.class === 'vendor-url') {
          const hostMatch = line.match(/https?:\/\/([^/\s'"]+)/i);
          if (!hostMatch) continue;
          const rowForHost = hostInRegistry(hostMatch[1], active);
          if (!rowForHost) continue;
          findingService = rowForHost.id;
        }

        if (
          row &&
          findingService === row.id &&
          (sectionHasOfficialMcpPath(
            sectionText,
            row.connector?.mcpNamespace
          ) ||
            sectionHasOfficialCli(sectionText, row.connector?.cli))
        ) {
          continue;
        }

        if (row?.status === 'investigate') continue;

        findings.push({
          schema: FINDING_SCHEMA,
          file: rel,
          line: absLine,
          service: findingService,
          class: findingClass,
          match: match[0],
          connector:
            row?.connector?.mcpNamespace ?? row?.connector?.cli ?? null,
          fingerprint: `connector-first-${findingService}`,
          patternId: pattern.id,
        });
      }
    }
  }
  return findings;
}

/** @typedef {{ schema: string, file: string, line: number, service: string, class: string, match: string, connector: string | null, fingerprint: string, patternId: string }} Finding */

/**
 * @param {string} root
 * @param {string[]} relativePaths
 */
export function runConnectorFirstScan(root, relativePaths) {
  const { services } = loadServiceConnectorRegistry(root);
  /** @type {Finding[]} */
  const findings = [];
  for (const rel of relativePaths) {
    if (!isScannableRelativePath(rel)) continue;
    const path = resolve(root, rel);
    if (!existsSync(path)) continue;
    const text = readFileSync(path, 'utf8');
    findings.push(...scanFileText(rel, text, { services }));
  }
  return { ok: findings.length === 0, findings, scanned: relativePaths.length };
}

export function loadConfig(path = CONFIG_PATH) {
  if (!existsSync(path)) {
    return { preflightEnforce: false, ratchetArmed: false, annotationCap: 40 };
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function loadRatchet(path = RATCHET_PATH) {
  if (!existsSync(path)) return { maxFindings: 999_999 };
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** @param {Finding[]} findings */
export function formatFindingLines(findings) {
  return findings.map(
    f =>
      `${f.file}:${f.line}: connector-first/${f.class} (${f.service}) ${f.match}`
  );
}

export function emitGithubWarnings(findings, cap = 40) {
  for (const f of findings.slice(0, cap)) {
    console.log(
      `::warning file=${f.file},line=${f.line},title=connector-first::${f.service} ${f.class}: ${f.match}`
    );
  }
  if (findings.length > cap) {
    console.log(
      `::warning::connector-first: ${findings.length - cap} more findings truncated`
    );
  }
}

export function emitMetric(findings) {
  const payload = {
    schema: METRIC_LOG_PREFIX,
    violationCount: findings.length,
    services: [...new Set(findings.map(f => f.service))],
  };
  console.log(`${METRIC_LOG_PREFIX} ${JSON.stringify(payload)}`);
}

/**
 * @param {string} root
 * @param {string[] | null} changedPaths null = full main scan
 */
export function runCheck(root, changedPaths = null) {
  const paths =
    changedPaths ??
    listScannableFiles(root).filter(p => existsSync(resolve(root, p)));
  const result = runConnectorFirstScan(root, paths);
  return result;
}

/**
 * Positional CLI paths for a scoped scan (excludes flags and --out value).
 * @param {string[]} argv
 */
export function cliScanPathArguments(argv) {
  const skip = new Set();
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) skip.add(i + 1);
  }
  return argv
    .filter((a, i) => !a.startsWith('-') && !skip.has(i))
    .filter(isScannableRelativePath);
}

/**
 * @param {string[]} argv
 * @param {boolean} fullMain
 * @returns {string[] | null}
 */
export function resolveScanPathList(argv, fullMain) {
  if (fullMain) return null;
  const skip = new Set();
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) skip.add(i + 1);
  }
  const positional = argv.filter((a, i) => !a.startsWith('-') && !skip.has(i));
  if (positional.length === 0) return null;
  return cliScanPathArguments(argv);
}

export function main(argv = process.argv.slice(2)) {
  const root = process.cwd();
  const fullMain = argv.includes('--main');
  const ratchetMode = argv.includes('--ratchet');
  const outIdx = argv.indexOf('--out');
  const outPath = outIdx >= 0 ? argv[outIdx + 1] : null;

  const pathList = resolveScanPathList(argv, fullMain);
  const result = runCheck(root, pathList);
  const lines = formatFindingLines(result.findings);
  for (const line of lines) process.stderr.write(`${line}\n`);

  emitMetric(result.findings);
  emitGithubWarnings(result.findings, loadConfig().annotationCap ?? 40);

  if (outPath) {
    mkdirSync(dirname(resolve(outPath)), { recursive: true });
    writeFileSync(
      outPath,
      result.findings.map(f => JSON.stringify(f)).join('\n') + '\n',
      'utf8'
    );
  }

  const mode = (process.env.RUN_MODE ?? 'report').toLowerCase();
  const config = loadConfig();
  const ratchet = loadRatchet();

  let exitCode = 0;
  if (ratchetMode && config.ratchetArmed) {
    if (result.findings.length > (ratchet.maxFindings ?? 0)) exitCode = 1;
  } else if (mode === 'enforce' && config.preflightEnforce) {
    if (!result.ok) exitCode = 1;
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    const summary = [
      '## Connector-first (advisory)',
      '',
      `Findings: **${result.findings.length}**`,
      '',
      ...lines.slice(0, 20).map(l => `- ${l}`),
    ].join('\n');
    writeFileSync(process.env.GITHUB_STEP_SUMMARY, summary, { flag: 'a' });
  }

  process.exitCode = exitCode;
  return result;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    main();
  } catch (error) {
    process.stderr.write(
      String(error instanceof Error ? error.message : error)
    );
    process.exitCode =
      (process.env.RUN_MODE ?? 'report').toLowerCase() === 'enforce' ? 1 : 0;
  }
}

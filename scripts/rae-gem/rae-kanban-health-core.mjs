/**
 * Rae's kanban health on Gem (JOV-17773): pure rules, no clock, no I/O.
 *
 * Inputs are what Hermes prints (`hermes kanban diagnostics --json`,
 * `hermes kanban list --status blocked --json`), the tail of the gateway
 * log, and the text of Rae's .env. Outputs are findings (one per stuck card
 * and rule) and the heartbeat the hosted dead-man reads.
 *
 * Findings carry only board, card id, rule, severity and age. Card titles,
 * bodies and error text stay on Gem: personal work never enters Linear.
 */

export const HEARTBEAT_SCHEMA = 'jovie.rae-kanban-health/v1';
export const FINGERPRINT_PREFIX = 'rae-kanban';
export const SEVERITY_RANK = Object.freeze({
  warning: 1,
  error: 2,
  critical: 3,
});

const ENV_LINE =
  /^\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_.-]*\s*=\s*(?<value>.*)$/;

export function cardFingerprint(board, taskId, kind) {
  return [FINGERPRINT_PREFIX, board, taskId, kind].join(':');
}

export function hostFingerprint(kind) {
  return [FINGERPRINT_PREFIX, 'gem', kind].join(':');
}

function ageSeconds(nowSeconds, since) {
  return Number.isFinite(since) && since > 0
    ? Math.max(0, Math.round(nowSeconds - since))
    : null;
}

/**
 * One finding per (card, rule). A blocked card with no diagnostic still
 * counts: Hermes parks a card as blocked after one terminal provider error.
 */
export function boardFindings({
  board,
  diagnostics = [],
  blocked = [],
  nowSeconds,
  minSeverity = 'warning',
}) {
  const floor = SEVERITY_RANK[minSeverity] ?? 1;
  const findings = new Map();
  for (const entry of diagnostics) {
    if (!entry?.task_id) continue;
    for (const diag of entry.diagnostics ?? []) {
      if ((SEVERITY_RANK[diag?.severity] ?? 0) < floor) continue;
      const kind = String(diag.kind ?? 'unknown');
      const fingerprint = cardFingerprint(board, entry.task_id, kind);
      findings.set(fingerprint, {
        fingerprint,
        board,
        taskId: entry.task_id,
        status: entry.status ?? null,
        kind,
        severity: diag.severity,
        ageSeconds:
          diag.data?.age_seconds ??
          ageSeconds(nowSeconds, diag.data?.ready_since ?? diag.first_seen_at),
        outcome: diag.data?.most_recent_outcome ?? null,
      });
    }
  }
  for (const task of blocked) {
    if (!task?.id || task.status !== 'blocked') continue;
    const covered = [...findings.values()].some(f => f.taskId === task.id);
    if (covered) continue;
    const fingerprint = cardFingerprint(board, task.id, 'blocked');
    findings.set(fingerprint, {
      fingerprint,
      board,
      taskId: task.id,
      status: 'blocked',
      kind: 'blocked',
      severity: 'error',
      ageSeconds: ageSeconds(nowSeconds, task.started_at ?? task.created_at),
      outcome: null,
    });
  }
  return [...findings.values()];
}

/** A gateway log line that reports a dispatcher failure. */
export function isDispatcherErrorLine(line) {
  return (
    /kanban dispatcher/i.test(line) &&
    /\b(ERROR|CRITICAL)\b|Traceback|exception/i.test(line)
  );
}

/**
 * Dispatcher health. A disabled dispatcher is the Mac bug that froze the
 * board from Dec 10: a gateway that runs but never claims a ready card. An
 * error stays open for an hour after the last one so one tick cannot hide it.
 */
export function dispatcherFindings({
  enabled,
  lastErrorAgeSeconds = null,
  errorWindowSeconds = 3600,
}) {
  const out = [];
  if (!enabled)
    out.push({
      fingerprint: hostFingerprint('dispatcher-disabled'),
      kind: 'dispatcher-disabled',
      severity: 'critical',
    });
  if (
    Number.isFinite(lastErrorAgeSeconds) &&
    lastErrorAgeSeconds <= errorWindowSeconds
  )
    out.push({
      fingerprint: hostFingerprint('dispatcher-error'),
      kind: 'dispatcher-error',
      severity: 'error',
    });
  return out;
}

/**
 * Line numbers python-dotenv cannot parse. Values are never returned, so the
 * caller can report the problem without printing a secret.
 */
export function envProblemLines(text) {
  const problems = [];
  const lines = String(text ?? '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const match = ENV_LINE.exec(raw);
    if (!match) {
      problems.push(i + 1);
      continue;
    }
    const value = match.groups.value.trim();
    const quote = value[0];
    if (quote === '"' || quote === "'") {
      const closed = value.indexOf(quote, 1);
      if (closed === -1) problems.push(i + 1);
    } else if (/\s/.test(value.replace(/\s+#.*$/, ''))) {
      problems.push(i + 1);
    }
  }
  return problems;
}

export function envFindings(problemLines) {
  return problemLines.length === 0
    ? []
    : [
        {
          fingerprint: hostFingerprint('env-unparseable'),
          kind: 'env-unparseable',
          severity: 'error',
          lines: problemLines,
        },
      ];
}

/**
 * The heartbeat the hosted dead-man reads. `lastHealthyAt` moves only on a
 * healthy tick, so a health loop that runs while the gateway is down still
 * looks silent and the dead-man fires.
 */
export function heartbeat({
  nowIso,
  previous = null,
  gatewayUp,
  dispatcherEnabled,
  checkOk,
  findings,
}) {
  const healthy = Boolean(gatewayUp && dispatcherEnabled && checkOk);
  return {
    schema: HEARTBEAT_SCHEMA,
    host: 'gem',
    at: nowIso,
    healthy,
    lastHealthyAt: healthy ? nowIso : (previous?.lastHealthyAt ?? null),
    gatewayUp: Boolean(gatewayUp),
    dispatcherEnabled: Boolean(dispatcherEnabled),
    findings: findings.length,
  };
}

/** Linear sync plan: open what is new, close what cleared. */
export function syncPlan(findings, openIssues) {
  const want = new Map(findings.map(f => [f.fingerprint, f]));
  const have = new Map();
  for (const issue of openIssues) {
    const fp = issueFingerprint(issue.title);
    if (fp) have.set(fp, issue);
  }
  return {
    open: [...want.values()].filter(f => !have.has(f.fingerprint)),
    close: [...have.entries()]
      .filter(([fp]) => !want.has(fp))
      .map(([, issue]) => issue),
  };
}

export function issueFingerprint(title) {
  const match =
    /\b(rae-kanban:[a-z0-9-]+:[A-Za-z0-9_-]+(?::[a-z0-9_-]+)?)\s*$/.exec(
      String(title ?? '')
    );
  return match ? match[1] : null;
}

function humanAge(seconds) {
  if (!Number.isFinite(seconds)) return 'unknown age';
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 172800) return `${Math.round(seconds / 3600)}h`;
  return `${Math.round(seconds / 86400)}d`;
}

const HOST_TITLES = {
  'dispatcher-disabled': 'Rae dispatcher on Gem is disabled',
  'dispatcher-error': 'Rae dispatcher on Gem logged an error',
  'env-unparseable': "Rae's .env on Gem has a line Hermes cannot parse",
};

export function issueTitle(finding) {
  if (finding.taskId)
    return `Rae board card stuck (${finding.kind}, ${humanAge(finding.ageSeconds)}): ${finding.fingerprint}`;
  return `${HOST_TITLES[finding.kind] ?? 'Rae on Gem needs attention'}: ${finding.fingerprint}`;
}

export function issueBody(finding) {
  const lines = [
    'Filed by the Rae kanban health check on Gem (JOV-17773).',
    '',
  ];
  if (finding.taskId) {
    lines.push(
      `- Board: \`${finding.board}\``,
      `- Card: \`${finding.taskId}\` (status \`${finding.status}\`)`,
      `- Rule: \`${finding.kind}\`, severity \`${finding.severity}\``,
      ...(finding.outcome
        ? [`- Last run outcome: \`${finding.outcome}\``]
        : []),
      '',
      'The card title and error text stay on Gem. Read them there:',
      `\`hermes kanban --board ${finding.board} show ${finding.taskId}\``
    );
  } else if (finding.kind === 'env-unparseable') {
    lines.push(
      `- Unparseable line numbers: ${finding.lines.join(', ')}`,
      '- Values are never read into this issue. Rewrite each line as one `NAME=value` line.'
    );
  } else {
    lines.push(
      `- Rule: \`${finding.kind}\``,
      '- See `~/.hermes/logs/gateway.log` on Gem.'
    );
  }
  lines.push(
    '',
    '## Definition of done',
    '- The next health check no longer reports this fingerprint, which closes this issue.'
  );
  return lines.join('\n');
}

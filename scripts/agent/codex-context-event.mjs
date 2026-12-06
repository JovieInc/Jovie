#!/usr/bin/env node
// Convert the latest Codex rollout token-count record into a lifecycle input.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** @param {string} rollout @param {string} threadId */
export function codexContextEvent(rollout, threadId) {
  if (typeof threadId !== 'string' || !threadId.trim()) {
    throw new Error('A lifecycle thread ID is required');
  }
  let latest = null;
  let lineNumber = 0;
  for (const line of rollout.split('\n')) {
    lineNumber++;
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      throw new Error(`Invalid Codex rollout JSON on line ${lineNumber}`);
    }
    if (entry?.type !== 'event_msg' || entry.payload?.type !== 'token_count')
      continue;
    const info = entry.payload.info;
    if (!info) continue; // Codex can emit rate-limit updates without usage.
    latest = {
      threadId,
      event: 'session_usage',
      at: entry.timestamp,
      contextUsed: info.last_token_usage?.total_tokens,
      contextMax: info.model_context_window,
    };
  }
  if (
    latest &&
    typeof latest.at === 'string' &&
    Number.isFinite(Date.parse(latest.at)) &&
    Number.isSafeInteger(latest.contextUsed) &&
    latest.contextUsed >= 0 &&
    Number.isSafeInteger(latest.contextMax) &&
    latest.contextMax > 0
  ) {
    return latest;
  }
  return null;
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const [threadId, file] = process.argv.slice(2);
  if (!threadId || !file) {
    process.stderr.write(
      'Usage: node scripts/agent/codex-context-event.mjs <thread-id> <rollout.jsonl>\n'
    );
    process.exitCode = 2;
  } else {
    try {
      const event = codexContextEvent(readFileSync(file, 'utf8'), threadId);
      if (event) process.stdout.write(`${JSON.stringify(event)}\n`);
    } catch (error) {
      process.stderr.write(
        `${error instanceof Error ? error.message : String(error)}\n`
      );
      process.exitCode = 1;
    }
  }
}

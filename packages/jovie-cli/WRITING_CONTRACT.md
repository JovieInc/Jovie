# CLI writing contract

Write for the person at a terminal and for the program reading the pipe. A
person should see what happened and what to do next. A program should never
have to interpret prose.

This contract applies to authored CLI text, not to the contents of a fetched
document, a creator profile, or a protocol message.

## Compose the help

1. Start with `Usage: jovie <command> [options]`. Use `Commands`, `Arguments`,
   `Options`, and `Examples` in sentence case. Omit sections that do not apply.
2. Start command and flag descriptions with a verb: “Create a smart link,”
   “Read inputs from stdin,” “Show the installed version.” Use no trailing
   period on a short description. Use “you” only when the reader must act.
3. Match the parser: `<value>` is required, `[--option <value>]` is optional.
   Use the same placeholder in usage, examples, and recovery instructions.
   Spell flags, fields, and environment variables exactly. Use `--help` to
   discover options for a specific command.
4. Keep help within 84 columns, including indentation. Use `helpRow` for
   options and `helpLines` for paragraphs. Put an example on its own line.

## Write the outcome

- Lead with the result. Print the URL, value, or rows, not “Success!” followed
  by the same data. If a result needs a label, make the label specific.
- Use one line per diagnostic: `<what failed>. <concrete fix>.`
  Name the failed operation and the flag, command, or value to change.
  Use `withFix(problem, fix)` to join the two. If recovery really depends on
  details, point to `--debug`; never suggest retrying a write that may already
  have succeeded.
- Distinguish absence from failure. “No audit events match” means an empty
  result; “Link not found. Check the ISRC, UPC, or URL” means failure. Leave
  empty arrays empty. Never turn a timeout or rate limit into “not found.”
- Do not print decorative banners, ASCII art, emoji, colors or escape
  sequences, spinners, greetings, praise, exclamation marks, repeated
  `Error:` or `Warning:` prefixes, “Oops,” “Please note,” or “Successfully.”
  Keep secrets, stacks, and verbose transport details out of default output.

## Choose a stream and format

| Invocation | Stdout | Stderr |
| --- | --- | --- |
| Terminal, or explicit `--text` | Primary result, requested help or version | Actionable diagnostic on failure |
| `--json` or piped stdout | One compact JSON value; `{ "content": "…" }` for text | Empty normally; explicit debug and environment warnings only |
| `--batch` or `--input <file>` on `link` / `music resolve` | One JSON object per input line; one error object if the batch cannot start | No progress output |
| `mesh watch` | One message per line; JSON in machine mode | Diagnostics only |
| `mcp` | MCP JSON-RPC messages, not CLI result envelopes on success | Diagnostics only |

Use `--text` when a script needs the legacy bare URL, raw Markdown, or
version string. `--json` and batch output take precedence over `--text`.
Use `writeJson` for JSON records; never concatenate prose with a record.
Diagnose failures through the existing `error.code` and `error.message`
fields; add no prose-based parsing dependencies. Do not rename fields,
rewrite machine codes, or change the shape of command data. An ambiguous
link carries candidates and exits `3`; it is not a generic error object.
Batch rows retain their existing success/error shapes and input order.

### Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success; fleet result `completed` or `handoff` |
| `1` | Failed request, unexpected CLI failure, batch item failure, or unsuccessful fleet result |
| `2` | Invalid input or usage; fleet result `unavailable` |
| `3` | Link needs a choice; fleet invocation error or result `in_progress` |
| `10` | Link `RATE_LIMITED` |
| `11` | Link `UNSUPPORTED_INPUT` |
| `12` | Link `NOT_FOUND` |
| `13` | Link `FEATURE_DISABLED` |
| `14` | Link `BUDGET_EXHAUSTED` |
| `15` | Link `LIMIT_REACHED` |
| `16` | Link `UPSTREAM_FAILURE` |

## Review changes offline

Read the terminal and piped output as separate experiences. Review help at
84 columns, parse stdout rather than comparing line prefixes, and test each
changed error's exit code, diagnostic, and stream. Run the CLI suite and
chaos gate with fixtures or loopback servers. Do not query live services.

Sources: [Apple Style Guide][apple], [Apple HIG: Writing][hig],
[Google developer documentation style guide][google], and the
[Command Line Interface Guidelines][clig].

[apple]: https://support.apple.com/guide/applestyleguide/welcome/web
[hig]: https://developer.apple.com/design/human-interface-guidelines/writing
[google]: https://developers.google.com/style/highlights
[clig]: https://clig.dev/

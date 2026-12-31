import Foundation

/// Noir Ion–inspired minimal HTML for local meeting summaries (no external assets).
public struct MeetingSummaryRenderer: Sendable {
  public init() {}

  public func markdownDocument(
    title: String,
    summary: MeetingSummaryStructured,
    transcriptMarkdown: String
  ) -> String {
    var lines: [String] = []
    lines.append("# \(title)")
    lines.append("")
    lines.append(summary.oneLineSummary)
    lines.append("")
    if !summary.decisions.isEmpty {
      lines.append("## Decisions")
      for item in summary.decisions {
        lines.append("- \(item)")
      }
      lines.append("")
    }
    if !summary.actionItems.isEmpty {
      lines.append("## Action items")
      for item in summary.actionItems {
        lines.append("- [ ] \(item)")
      }
      lines.append("")
    }
    if !summary.openQuestions.isEmpty {
      lines.append("## Open questions")
      for item in summary.openQuestions {
        lines.append("- \(item)")
      }
      lines.append("")
    }
    if !transcriptMarkdown.isEmpty {
      lines.append("## Transcript")
      lines.append("")
      lines.append(transcriptMarkdown)
    }
    return lines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines) + "\n"
  }

  public func htmlDocument(
    title: String,
    summary: MeetingSummaryStructured,
    transcriptMarkdown: String
  ) -> String {
    let body = htmlBody(summary: summary, transcriptMarkdown: transcriptMarkdown)
    return """
    <!doctype html>
    <html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>\(escapeHTML(title))</title>
      <style>
        :root { color-scheme: dark; --bg: #0b0c0f; --text: #f4f4f5; --muted: #a1a1aa; --accent: #5b8def; --border: #27272a; }
        body { font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; font-size: 14px; line-height: 1.5; margin: 2rem; background: var(--bg); color: var(--text); max-width: 48rem; }
        h1 { font-size: 1.5rem; font-weight: 600; margin: 0 0 1rem; }
        h2 { font-size: 1.125rem; font-weight: 600; margin: 1.5rem 0 0.5rem; color: var(--text); }
        p.lede { color: var(--muted); margin: 0 0 1.25rem; }
        ul { padding-left: 1.25rem; margin: 0.25rem 0 1rem; }
        li { margin: 0.25rem 0; }
        section.transcript { border-top: 1px solid var(--border); padding-top: 1rem; margin-top: 1.5rem; white-space: pre-wrap; }
        strong { color: var(--accent); font-weight: 600; }
      </style>
    </head>
    <body>
      <h1>\(escapeHTML(title))</h1>
      \(body)
    </body>
    </html>
    """
  }

  private func htmlBody(summary: MeetingSummaryStructured, transcriptMarkdown: String) -> String {
    var parts: [String] = []
    parts.append("<p class=\"lede\">\(escapeHTML(summary.oneLineSummary))</p>")
    if !summary.decisions.isEmpty {
      parts.append("<h2>Decisions</h2><ul>")
      for item in summary.decisions {
        parts.append("<li>\(escapeHTML(item))</li>")
      }
      parts.append("</ul>")
    }
    if !summary.actionItems.isEmpty {
      parts.append("<h2>Action items</h2><ul>")
      for item in summary.actionItems {
        parts.append("<li>\(escapeHTML(item))</li>")
      }
      parts.append("</ul>")
    }
    if !summary.openQuestions.isEmpty {
      parts.append("<h2>Open questions</h2><ul>")
      for item in summary.openQuestions {
        parts.append("<li>\(escapeHTML(item))</li>")
      }
      parts.append("</ul>")
    }
    if !transcriptMarkdown.isEmpty {
      let transcriptHTML = escapeHTML(transcriptMarkdown)
        .replacingOccurrences(of: "**Me:**", with: "<strong>Me:</strong>")
        .replacingOccurrences(of: "**Remote:**", with: "<strong>Remote:</strong>")
      parts.append("<section class=\"transcript\"><h2>Transcript</h2>\(transcriptHTML)</section>")
    }
    return parts.joined(separator: "\n")
  }

  private func escapeHTML(_ value: String) -> String {
    value
      .replacingOccurrences(of: "&", with: "&amp;")
      .replacingOccurrences(of: "<", with: "&lt;")
      .replacingOccurrences(of: ">", with: "&gt;")
      .replacingOccurrences(of: "\"", with: "&quot;")
  }
}
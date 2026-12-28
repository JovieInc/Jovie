import {
  emailFooterLine,
  emailList,
  emailParagraph,
  renderEmailLayout,
} from '../layout';
import { escapeHtml } from '../utils';

const WHY_EMAIL =
  "The text and the phone alert didn't go through, so this came by email.";

/** The backup for an alert to Tim that neither the text nor the phone alert delivered. */
export function getFounderAlertEmail(alert: {
  headline: string;
  lines: readonly string[];
}) {
  const { headline, lines } = alert;
  return {
    subject: headline,
    text: [headline, ...lines, WHY_EMAIL].join('\n\n'),
    html: renderEmailLayout({
      title: headline,
      heading: headline,
      bodyHtml:
        lines.length > 1
          ? emailList(lines)
          : lines.map(line => emailParagraph(escapeHtml(line))).join(''),
      footerHtml: [emailFooterLine(WHY_EMAIL)],
    }),
  };
}

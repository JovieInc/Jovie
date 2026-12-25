/**
 * Verification approved email: a short personal note from Tim.
 */

import { emailParagraph, renderEmailLayout } from '../layout';
import { escapeHtml } from '../utils';

const VERIFICATION_APPROVED_BODY =
  'Hey, just saw you requested verification - pushed it through for you. Really excited to have you on the product. Let me know if you have any questions or feedback.';

export interface VerificationApprovedTemplateData {
  /** Already-validated greeting name, or a generic greeting */
  greetingName: string;
}

export function getVerificationApprovedEmail(
  data: VerificationApprovedTemplateData
) {
  const subject = 'Quick update from Tim';
  return {
    subject,
    text: `${data.greetingName},\n\n${VERIFICATION_APPROVED_BODY}\n\n- Tim`,
    html: renderEmailLayout({
      title: subject,
      bodyHtml: [
        emailParagraph(`${escapeHtml(data.greetingName)},`),
        emailParagraph(VERIFICATION_APPROVED_BODY),
        emailParagraph('- Tim'),
      ].join(''),
    }),
  };
}

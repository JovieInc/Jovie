import { z } from 'zod';

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\r\n\u2028\u2029]+$/);
const base = {
  profileId: z.uuid(),
  requestId: z.uuid(),
  email: z.email().max(254),
  website: z.literal(''),
  token: z.string().max(2048),
};
const note = z.string().trim().max(1500);
export const inquirySchema = z.discriminatedUnion('category', [
  z.strictObject({
    ...base,
    category: z.literal('booking'),
    date: z.iso.date(),
    city: line(100),
    venue: line(160),
    details: note.default(''),
  }),
  z.strictObject({
    ...base,
    category: z.literal('press'),
    outlet: line(160),
    need: note.min(1),
    deadline: z.union([z.iso.date(), z.literal('')]).default(''),
  }),
]);
export type Submission = z.infer<typeof inquirySchema>;

export function inquiryMessage(data: Submission) {
  const fields =
    data.category === 'booking'
      ? [
          ['Date', data.date],
          ['City', data.city],
          ['Venue or event', data.venue],
          ['Anything else', data.details],
        ]
      : [
          ['Outlet', data.outlet],
          ['Request', data.need],
          ['Deadline', data.deadline],
        ];
  return fields
    .filter(([, value]) => value)
    .map(([label, value]) => label + ': ' + value)
    .join('\n');
}

// Plain text only. Break automatic URL and address recognition in mail clients.
export function quotedText(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/[.@:/\\。．]/gu, '\u200b$&\u200b')
    .split(/[\r\n\u2028\u2029]/u)
    .map(line => '> ' + line)
    .join('\n');
}

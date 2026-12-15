import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { LegalMarkdownReader } from './LegalMarkdownReader';

const longHtml = `
  <h2>Data processing agreement for international transfers</h2>
  <p>
    This section explains the safeguards that apply when personal data moves
    outside the country where it was collected, including the standard
    contractual clauses we rely on and how you can request a copy.
  </p>
  <table>
    <thead><tr><th>Region</th><th>Safeguard</th></tr></thead>
    <tbody><tr><td>European Economic Area</td><td>Standard contractual clauses</td></tr></tbody>
  </table>
  <pre><code>retention_days = 365</code></pre>
`;

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl' lang='ar'>
      <Story />
    </div>
  );
}

/**
 * Rendered states of the legal markdown surface: an empty document, a document
 * with long tables and code, and the same surface in a right-to-left locale.
 */
const meta = {
  title: 'Molecules/LegalMarkdownReader/States',
  component: LegalMarkdownReader,
  parameters: { layout: 'padded' },
  args: { html: longHtml },
} satisfies Meta<typeof LegalMarkdownReader>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: the document has no content yet. */
export const EmptyDocument: Story = {
  args: { html: '' },
};

/** Long content: wide tables and a code block in a narrow column. */
export const LongContentDocument: Story = {
  args: { html: longHtml, className: 'max-w-prose' },
};

/** Right to left: the legal document in an Arabic locale. */
export const RtlOverflow: Story = {
  args: {
    html: '<h2>نظرة عامة</h2><p>نوضح هنا كيفية معالجة بياناتك وحسابك.</p>',
  },
  decorators: [RtlFrame],
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { DocumentTitle, documentFields } from './DocumentTitle';

const meta = {
  title: 'Organisms/DocumentTitle',
  component: DocumentTitle,
  args: {
    label: 'Document Title',
    placeholder: 'Untitled document',
    value: 'North Window release notes',
    onChange: () => {},
  },
  render: function EditableHeading(args) {
    const [value, setValue] = useState(args.value);
    return (
      <div {...documentFields}>
        <DocumentTitle {...args} value={value} onChange={setValue} />
      </div>
    );
  },
} satisfies Meta<typeof DocumentTitle>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Empty: StoryObj<typeof meta> = { args: { value: '' } };

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { DeferredSelect } from './deferred-select';

export default {
  title: 'UI/Atoms/DeferredSelect',
  component: DeferredSelect,
} satisfies Meta<typeof DeferredSelect>;

export const LinkAccess: StoryObj = {
  render: function Field() {
    const [value, setValue] = useState('private');
    return (
      <DeferredSelect
        label='Link Access'
        value={value}
        onValueChange={setValue}
        options={[
          { value: 'private', label: 'Private' },
          { value: 'public', label: 'Public' },
        ]}
      />
    );
  },
};

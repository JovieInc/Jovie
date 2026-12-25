import { useState } from 'react';
import { LibraryLinkAccess } from './LibraryLinkAccess';

const meta = { title: 'Library/Link Access', component: LibraryLinkAccess };
export default meta;

export const Private = {
  render: function Access() {
    const [value, setValue] = useState<'hidden' | 'visible'>('hidden');
    return (
      <LibraryLinkAccess
        value={value}
        onValueChange={v => setValue(v === 'visible' ? 'visible' : 'hidden')}
      />
    );
  },
};
export const ReadOnly = { args: { value: 'visible', disabled: true } };

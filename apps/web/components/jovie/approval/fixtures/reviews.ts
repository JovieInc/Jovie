import type { Decorator } from '@storybook/nextjs-vite';
import { createElement } from 'react';
import type { Approval } from '../approval';
export const first: Approval = {
  kind: 'task',
  version: 1,
  id: 'first',
  name: 'North Window',
  detail: 'Ready for January 15',
  deadline: 1,
};
export const show: Approval = {
  ...first,
  id: 'second',
  name: 'Riverside at dusk',
  deadline: 2,
  show: true,
};
export const long = {
  ...first,
  name: 'Approve the North Window link for the spring acoustic tour and the extended live edition recorded in January',
};
export const arabic = {
  ...first,
  name: 'الموافقة على الرابط الجديد للحفل القادم في الخامس عشر من يناير'.repeat(
    3
  ),
};
export const longContent = createElement(
  'div',
  { className: 'truncate' },
  long.name.repeat(3)
);
export const rtl: Decorator = Story =>
  createElement('div', { dir: 'rtl' }, createElement(Story));

export const failure = (message: string) => ({
  args: {
    onDecision: async () => {
      throw new Error(message);
    },
  },
});

import { describe, expect, it } from 'vitest';
import { checkStoryMatchesComponent } from '../../component-ship-policy.mjs';

describe('component-ship story matrix prop (JOV-14425)', () => {
  it('requires args or JSX for disabled prop, not story file substring', () => {
    const source = `
      export interface WidgetProps { readonly disabled?: boolean; }
      export function Widget({ disabled }: WidgetProps) {
        return <button disabled={disabled}>x</button>;
      }`;
    const storyNoArgs = `
      import { Widget } from './Widget';
      export default { component: Widget };
      export const Default = { args: {} };
    `;
    expect(
      checkStoryMatchesComponent({
        componentSource: source,
        storySource: storyNoArgs,
        componentRel: 'x/Widget.tsx',
        storyRel: 'x/Widget.stories.tsx',
      }).ok
    ).toBe(false);
    const storyWithArgs = `
      import { Widget } from './Widget';
      export default { component: Widget };
      export const Disabled = { args: { disabled: true } };
    `;
    expect(
      checkStoryMatchesComponent({
        componentSource: source,
        storySource: storyWithArgs,
        componentRel: 'x/Widget.tsx',
        storyRel: 'x/Widget.stories.tsx',
      }).ok
    ).toBe(true);
  });
});

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ChatInputLeadingSlot } from './ChatInputLeadingSlot';

describe('ChatInputLeadingSlot', () => {
  it('shows the attach element only in the pill', () => {
    const attach = <button type='button'>Attach</button>;
    const view = render(
      <ChatInputLeadingSlot placement='pill' attach={attach} />
    );
    expect(screen.getByRole('button', { name: 'Attach' })).toBeVisible();
    view.rerender(<ChatInputLeadingSlot placement='field' attach={attach} />);
    expect(screen.queryByRole('button', { name: 'Attach' })).toBeNull();
  });

  it('draws no O anchor outside a page composer', async () => {
    const view = render(<ChatInputLeadingSlot placement='field' />);
    expect(view.container.querySelector('[data-o-anchor]')).toBeNull();
    await expectNoA11yViolations(view.container);
  });
});

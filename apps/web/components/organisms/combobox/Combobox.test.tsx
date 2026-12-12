import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { Combobox } from './Combobox';

vi.unmock('@headlessui/react');

const options = [
  { id: 'one', name: 'First Artist' },
  { id: 'two', name: 'Second Artist' },
];
const legacyTextWhiteClass = ['text', 'white'].join('-');

describe('Combobox', () => {
  it('uses tokenized combobox input surface states', () => {
    render(
      <Combobox
        options={options}
        value={null}
        onChange={vi.fn()}
        onInputChange={vi.fn()}
      />
    );

    const input = screen.getByLabelText('Search for an artist');
    const surface = input.closest('[data-combobox-surface]');
    expect(surface?.className).toContain('bg-surface-0');
    expect(surface?.className).toContain('border-subtle');
    expect(surface?.className).toContain('focus-within:ring-focus/25');
    expect(input.className).toContain('text-primary-token');
    expect(input.className).toContain('placeholder:text-tertiary-token');
    expect(input.className).not.toContain(legacyTextWhiteClass);
    expect(
      screen.getByRole('button', { name: 'Open dropdown' }).className
    ).toContain('text-tertiary-token');
  });

  it('uses the canonical spinner while results are loading', () => {
    render(
      <Combobox
        options={options}
        value={null}
        onChange={vi.fn()}
        onInputChange={vi.fn()}
        isLoading
      />
    );

    expect(screen.getByRole('status', { name: 'Loading' })).toHaveAttribute(
      'data-size',
      'sm'
    );
  });

  it('does not select retained results while a new search is loading', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Combobox
        options={options}
        value={null}
        onChange={onChange}
        onInputChange={vi.fn()}
        isLoading
      />
    );

    await user.type(screen.getByRole('combobox'), 'First');
    await user.keyboard('{ArrowDown}{Enter}');

    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not select an active result removed by an async response', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const props = {
      value: null,
      onChange,
      onInputChange: vi.fn(),
    };
    const view = render(<Combobox {...props} options={options} />);

    await user.type(screen.getByRole('combobox'), 'First');
    await user.keyboard('{ArrowDown}');
    view.rerender(<Combobox {...props} options={[options[1]]} />);
    await user.keyboard('{Enter}');

    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('Combobox accessibility', () => {
  it('has no axe violations in its idle and error states', async () => {
    const idle = render(
      <Combobox
        options={options}
        value={null}
        onChange={vi.fn()}
        onInputChange={vi.fn()}
      />
    );
    await expectNoA11yViolations(idle.container);
    idle.unmount();

    const failed = render(
      <Combobox
        options={options}
        value={null}
        onChange={vi.fn()}
        onInputChange={vi.fn()}
        error='Artist search is unavailable right now.'
      />
    );
    await expectNoA11yViolations(failed.container);
  });
});

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { InlineEditRow } from './InlineEditRow';

describe('InlineEditRow', () => {
  it('renders the label and value', () => {
    render(
      <InlineEditRow
        label='Title'
        value='Lost in the Light'
        onCommit={() => undefined}
      />
    );
    expect(screen.getByText('Title')).toBeInTheDocument();
    expect(screen.getByText('Lost in the Light')).toBeInTheDocument();
  });

  it('hides the edit pencil and skips hover surface when read-only', () => {
    render(<InlineEditRow label='ID' value='trk-1' />);
    expect(screen.queryByRole('button', { name: 'Edit ID' })).toBeNull();
  });

  it('shows the pencil on the row when editable', () => {
    render(
      <InlineEditRow label='Title' value='X' onCommit={() => undefined} />
    );
    expect(
      screen.getByRole('button', { name: 'Edit Title' })
    ).toBeInTheDocument();
  });

  it('enters edit mode when the row is clicked', () => {
    render(
      <InlineEditRow label='Title' value='X' onCommit={() => undefined} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit Title' }));
    expect(
      screen.getByRole('textbox', { name: 'Edit Title' })
    ).toBeInTheDocument();
  });

  it('commits on Enter and fires onCommit with the new value', () => {
    const onCommit = vi.fn();
    render(<InlineEditRow label='Title' value='Old' onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Title' }));
    const input = screen.getByRole('textbox', {
      name: 'Edit Title',
    }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'New' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCommit).toHaveBeenCalledWith('New');
  });

  it('cancels on Escape without firing onCommit', () => {
    const onCommit = vi.fn();
    render(<InlineEditRow label='Title' value='Old' onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Title' }));
    const input = screen.getByRole('textbox', {
      name: 'Edit Title',
    }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'New' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onCommit).not.toHaveBeenCalled();
    // After cancel, the read-only row should be back
    expect(screen.queryByRole('textbox', { name: 'Edit Title' })).toBeNull();
  });

  it('saves on Tab and moves focus to the next field', async () => {
    const user = userEvent.setup();
    const saveTitle = vi.fn();
    render(
      <dl className='m-0 flex flex-col'>
        <InlineEditRow
          label='Title'
          value='Old'
          onCommit={saveTitle}
          sourceLabel='From file tags'
        />
        <InlineEditRow label='Genre' value='House' onCommit={vi.fn()} />
      </dl>
    );

    await user.tab();
    expect(screen.getByRole('button', { name: 'Edit Title' })).toHaveFocus();
    await user.keyboard('{Enter}');
    const input = screen.getByRole('textbox', { name: 'Edit Title' });
    await user.clear(input);
    await user.type(input, 'New');
    await user.tab();

    expect(saveTitle).toHaveBeenCalledExactlyOnceWith('New');
    expect(screen.getByRole('button', { name: 'Edit Genre' })).toHaveFocus();
  });

  it('skips onCommit when the value is unchanged', () => {
    const onCommit = vi.fn();
    render(<InlineEditRow label='Title' value='Same' onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Title' }));
    const input = screen.getByRole('textbox', {
      name: 'Edit Title',
    }) as HTMLInputElement;
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('applies mono tone classes', () => {
    render(
      <InlineEditRow
        label='Key'
        value='C#m'
        valueTone='mono'
        onCommit={() => undefined}
      />
    );
    expect(screen.getByText('C#m').className).toContain('font-mono');
  });

  it('applies tabular tone classes', () => {
    render(
      <InlineEditRow
        label='BPM'
        value='128'
        valueTone='tabular'
        onCommit={() => undefined}
      />
    );
    expect(screen.getByText('128').className).toContain('tabular-nums');
  });
});

describe('InlineEditRow accessibility', () => {
  it('has no axe violations for editable and read-only rows', async () => {
    const editable = render(
      <dl className='m-0 flex w-72 flex-col'>
        <InlineEditRow label='BPM' value='124' onCommit={vi.fn()} />
      </dl>
    );
    await expectNoA11yViolations(editable.container);
    editable.unmount();
    const readOnly = render(
      <dl className='m-0 flex w-72 flex-col'>
        <InlineEditRow label='ISRC' value='' />
      </dl>
    );
    await expectNoA11yViolations(readOnly.container);
  });

  it('keeps the row in place when it turns editable (JOV-18360)', () => {
    render(
      <InlineEditRow label='Title' value='X' onCommit={() => undefined} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit Title' }));
    const value = screen
      .getByRole('textbox', { name: 'Edit Title' })
      .closest('dd');
    // The field's border hangs outside the row, so the text does not move.
    expect(value?.parentElement).toHaveClass('-mx-0.5');
    expect(value).toHaveClass('ms-1.5', '-me-px', 'min-h-6');
  });
});

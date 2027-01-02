import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { BioEditor } from './BioEditor';

function setup(initial = 'We are Low Harbour.') {
  const onSave = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <BioEditor initial={initial} onSave={onSave} onClose={onClose} />
  );
  const field = screen.getByRole('textbox', { name: 'Bio' });
  return { ...view, field, onSave, onClose };
}

describe('BioEditor', () => {
  it('opens focused with the caret at the end', async () => {
    const { container, field } = setup();
    expect(field).toHaveFocus();
    expect(field).toHaveProperty('selectionStart', 19);
    await expectNoA11yViolations(container);
  });

  it('saves the trimmed text on blur', () => {
    const { field, onSave, onClose } = setup();
    fireEvent.change(field, { target: { value: ' New words. ' } });
    fireEvent.blur(field);
    expect(onSave).toHaveBeenCalledExactlyOnceWith('New words.');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('saves nothing when the text is unchanged', () => {
    const { field, onSave, onClose } = setup();
    fireEvent.blur(field);
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('saves an emptied bio as empty', () => {
    const { field, onSave } = setup();
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);
    expect(onSave).toHaveBeenCalledExactlyOnceWith('');
  });

  it('closes without saving on Escape', () => {
    const { field, onSave, onClose } = setup();
    fireEvent.change(field, { target: { value: 'Not this.' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

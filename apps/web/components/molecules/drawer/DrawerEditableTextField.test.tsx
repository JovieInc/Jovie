import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
// Drift T2.1: IconButton alias retirement — callsite migration coverage.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DrawerEditableTextField } from './DrawerEditableTextField';

const writeText = vi.fn().mockResolvedValue(undefined);

describe('DrawerEditableTextField', () => {
  beforeEach(() => {
    writeText.mockClear();
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
  });

  it('renders display text with actions and enters edit mode on click', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);

    render(
      <DrawerEditableTextField
        label='ISRC'
        value='QMT671400005'
        editable
        onSave={onSave}
        copyValue='QMT671400005'
      />
    );

    expect(screen.getByText('QMT671400005')).toBeInTheDocument();
    expect(screen.getByLabelText('Copy ISRC')).toBeInTheDocument();

    const trigger = screen.getByRole('button', { name: /Edit ISRC/ });
    // Named from content (WCAG 2.5.3 Label in Name): the accessible name
    // must contain the visible value or axe 4.14 flags
    // label-content-name-mismatch on the /product/isrc marketing capture.
    expect(trigger).not.toHaveAttribute('aria-label');
    expect(trigger).toHaveTextContent('QMT671400005');
    // The sr-only prefix comes first so the accessible name still contains
    // the visible value (WCAG 2.5.3 label-in-name).
    expect(trigger).toHaveAccessibleName(/^Edit ISRC:/);
    fireEvent.click(trigger);

    const input = screen.getByLabelText('Edit ISRC');
    fireEvent.change(input, { target: { value: ' QMT671400006 ' } });
    fireEvent.blur(input);

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith('QMT671400006');
    });
  });

  it('renders compact copy actions that match metadata row density', () => {
    render(
      <DrawerEditableTextField
        label='UPC'
        value='5054227019579'
        copyValue='5054227019579'
        density='inline'
      />
    );

    const copyButton = screen.getByLabelText('Copy UPC');
    // IconButton size=xs → Button icon-xs (h-6 w-6); replaces DrawerInline min-h-6.
    expect(copyButton.className).toContain('h-6');
    expect(copyButton.className).toContain('w-6');
  });

  it('copies the current value from display mode', async () => {
    render(
      <DrawerEditableTextField
        label='UPC'
        value='5054227019579'
        copyValue='5054227019579'
      />
    );

    fireEvent.click(screen.getByLabelText('Copy UPC'));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('5054227019579');
    });
  });

  it('preserves the draft when the backing value changes mid-edit', () => {
    const { rerender } = render(
      <DrawerEditableTextField label='Label' value='Original' editable />
    );

    fireEvent.click(screen.getByRole('button', { name: /Edit Label/ }));
    fireEvent.change(screen.getByLabelText('Edit Label'), {
      target: { value: 'Unsaved draft' },
    });

    rerender(
      <DrawerEditableTextField label='Label' value='Replacement' editable />
    );

    expect(screen.getByRole('textbox', { name: 'Edit Label' })).toHaveValue(
      'Unsaved draft'
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Discard draft for Label' })
    );
    expect(screen.getByText('Replacement')).toBeInTheDocument();
  });

  it('preserves the trailing action slot while editing', () => {
    render(
      <DrawerEditableTextField
        label='Spotify URL'
        value='https://open.spotify.com/artist/4u'
        editable
        copyValue='https://open.spotify.com/artist/4u'
        actions={[
          {
            id: 'open-link',
            ariaLabel: 'Open Spotify URL',
            href: 'https://open.spotify.com/artist/4u',
          },
        ]}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Edit Spotify URL/ }));

    screen.getByRole('textbox', { name: 'Edit Spotify URL' });
    const actionSlot = document.querySelector(
      '[data-slot="drawer-editable-text-field-actions"][aria-hidden="true"]'
    );

    expect(actionSlot).not.toBeNull();
    expect(actionSlot?.children).toHaveLength(2);
    expect(screen.queryByLabelText('Copy Spotify URL')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Open Spotify URL')).not.toBeInTheDocument();
  });

  it('renders the edit trigger through the design-system plain button', () => {
    render(<DrawerEditableTextField label='Title' value='Nova' editable />);
    expect(screen.getByRole('button', { name: /Nova/ })).toHaveAttribute(
      'data-slot',
      'plain-button'
    );
  });
});

describe('DrawerEditableTextField control heights (JOV-12567)', () => {
  it('sits on the 28px control and 44px bar contract', () => {
    const source = readFileSync(
      resolve(__dirname, './editable-text-field-styles.ts'),
      'utf8'
    );

    expect(source).toContain("'h-7 rounded-lg px-2.5'");
    expect(source).not.toContain("'h-8 w-full");
    expect(source).not.toContain("'h-8 rounded-lg");
  });
});

describe('DrawerEditableTextField row size (JOV-18360)', () => {
  it.each([
    ['inline', false],
    ['inline', true],
    ['comfortable', false],
    ['comfortable', true],
  ] as const)(
    'keeps the %s row in the layout under its field (multiline: %s)',
    async (density, multiline) => {
      const user = userEvent.setup();
      render(
        <DrawerEditableTextField
          label='Location'
          value=''
          emptyLabel='Add location'
          editable
          density={density}
          multiline={multiline}
        />
      );
      const trigger = screen.getByRole('button', { name: /Add location/ });
      const box = (element: Element) =>
        [...element.classList].filter(name =>
          /^(?:min-)?h-|^p[xy]?-|^border$/.test(name)
        );
      const before = box(trigger);
      await user.click(trigger);

      const field = screen.getByRole('textbox', { name: 'Edit Location' });
      const row = field
        .closest('[data-slot="drawer-editable-text-field"]')
        ?.querySelector('[data-slot="drawer-editable-text-field-row"]');
      expect(row).toHaveAttribute('aria-hidden', 'true');
      expect(row).toHaveTextContent('Add location');
      for (const name of before) expect(row).toHaveClass(name);
      expect(field.closest('.absolute')).not.toBeNull();
    }
  );

  it('floats a failed save over the rows below', async () => {
    const user = userEvent.setup();
    render(
      <DrawerEditableTextField
        label='Location'
        value='Lisbon'
        editable
        onSave={vi.fn().mockRejectedValue(new Error('Not saved'))}
      />
    );
    await user.click(screen.getByRole('button', { name: /Lisbon/ }));
    await user.keyboard('Porto{Enter}');
    expect((await screen.findByRole('alert')).parentElement).toHaveClass(
      'absolute'
    );
  });
});

describe('DrawerEditableTextField multiline editing', () => {
  it.each(['Control', 'Meta'])(
    'keeps line breaks local until %s+Enter commits and restores focus',
    async modifier => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      render(
        <DrawerEditableTextField
          label='Bio'
          value='Original bio'
          editable
          multiline
          maxLength={512}
          onSave={onSave}
        />
      );

      await user.click(screen.getByRole('button', { name: /^Edit Bio:/ }));
      const input = screen.getByRole('textbox', { name: 'Edit Bio' });
      expect(input.tagName).toBe('TEXTAREA');
      expect(input).toHaveFocus();
      await user.clear(input);
      await user.type(input, 'First line{Enter}Second line');
      expect(input).toHaveValue('First line\nSecond line');
      expect(onSave).not.toHaveBeenCalled();

      await user.keyboard(`{${modifier}>}{Enter}{/${modifier}}`);
      expect(onSave).toHaveBeenCalledExactlyOnceWith('First line\nSecond line');
      expect(screen.getByRole('button', { name: /^Edit Bio:/ })).toHaveFocus();
    }
  );

  it('commits on blur while preserving the next control focus', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <>
        <DrawerEditableTextField
          label='Bio'
          value='Original bio'
          editable
          multiline
          onSave={onSave}
        />
        <button type='button'>Next Field</button>
      </>
    );

    await user.click(screen.getByRole('button', { name: /^Edit Bio:/ }));
    const input = screen.getByRole('textbox', { name: 'Edit Bio' });
    await user.clear(input);
    await user.type(input, 'Updated bio');
    await user.tab();

    expect(onSave).toHaveBeenCalledExactlyOnceWith('Updated bio');
    expect(screen.getByRole('button', { name: 'Next Field' })).toHaveFocus();
  });

  it.each([false, true])(
    'cancels without dismissing the rail and restores trigger focus (multiline=%s)',
    async multiline => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      const onDocumentKeyDown = vi.fn();
      render(
        <DrawerEditableTextField
          label='Bio'
          value='Original bio'
          editable
          multiline={multiline}
          onSave={onSave}
        />
      );

      await user.click(screen.getByRole('button', { name: /^Edit Bio:/ }));
      const input = screen.getByRole('textbox', { name: 'Edit Bio' });
      await user.clear(input);
      await user.type(input, 'Unsaved bio');
      document.addEventListener('keydown', onDocumentKeyDown);
      try {
        await user.keyboard('{Escape}');
        expect(onDocumentKeyDown).not.toHaveBeenCalled();
      } finally {
        document.removeEventListener('keydown', onDocumentKeyDown);
      }

      expect(onSave).not.toHaveBeenCalled();
      const trigger = screen.getByRole('button', { name: /^Edit Bio:/ });
      expect(trigger).toHaveFocus();
      expect(trigger).toHaveTextContent('Original bio');
      await user.keyboard('{Enter}');
      expect(screen.getByRole('textbox', { name: 'Edit Bio' })).toHaveValue(
        'Original bio'
      );
    }
  );

  it.each([false, true])(
    'enforces the native maximum length (multiline=%s)',
    async multiline => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue(undefined);
      render(
        <DrawerEditableTextField
          label='Name'
          value=''
          editable
          multiline={multiline}
          maxLength={4}
          onSave={onSave}
        />
      );
      await user.click(screen.getByRole('button', { name: /^Edit Name:/ }));
      const input = screen.getByRole('textbox', { name: 'Edit Name' });
      expect(input.tagName).toBe(multiline ? 'TEXTAREA' : 'INPUT');
      await user.type(input, 'abcdef');
      expect(input).toHaveValue('abcd');
      await user.keyboard(
        multiline ? '{Control>}{Enter}{/Control}' : '{Enter}'
      );
      expect(onSave).toHaveBeenCalledExactlyOnceWith('abcd');
    }
  );

  it('does not submit an input-method composition', () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <DrawerEditableTextField
        label='Bio'
        value='Original bio'
        editable
        multiline
        onSave={onSave}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Edit Bio:/ }));
    const input = screen.getByRole('textbox', { name: 'Edit Bio' });
    fireEvent.change(input, { target: { value: 'Draft' } });
    fireEvent.keyDown(input, {
      key: 'Enter',
      ctrlKey: true,
      isComposing: true,
    });
    expect(onSave).not.toHaveBeenCalled();
    expect(input).toHaveFocus();
    expect(input).toHaveValue('Draft');
  });

  it('preserves multiline text and copy actions in read-only mode', async () => {
    render(
      <DrawerEditableTextField
        label='Bio'
        value={'First line\nSecond line'}
        multiline
      />
    );
    const value = screen.getByText('First line Second line');
    expect(value.textContent).toBe('First line\nSecond line');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Edit Bio:/ })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy Bio' })).toBeEnabled();
  });
});

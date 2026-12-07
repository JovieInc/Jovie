import { TooltipProvider } from '@jovie/ui';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReleaseMetadata } from './ReleaseMetadata';
import {
  EmptyOptionalMetadata,
  ErrorSavingLabel,
  LongContent,
  PartialMetadata,
  RtlMetadata,
} from './ReleaseMetadata.states.stories';
import metadataStories from './ReleaseMetadata.stories';

const { release: mockRelease } = metadataStories.args;

describe('ReleaseMetadata certification', () => {
  it.each([
    {
      name: 'empty optional metadata',
      release: EmptyOptionalMetadata.args?.release,
    },
    { name: 'partial metadata', release: PartialMetadata.args?.release },
    { name: 'long content', release: LongContent.args?.release },
    { name: 'RTL', release: RtlMetadata.args?.release, dir: 'rtl' },
  ])('renders accessible $name', async ({ release, dir }) => {
    const { container } = render(
      <TooltipProvider>
        <div dir={dir}>
          <ReleaseMetadata release={release ?? mockRelease} />
        </div>
      </TooltipProvider>
    );
    expect(screen.getByText('Type')).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it('saves normalized identifiers and metadata, and selects a Canvas status', async () => {
    const user = userEvent.setup();
    const onSaveMetadata = vi.fn(async () => {});
    const onSavePrimaryIsrc = vi.fn(async () => {});
    const onCanvasStatusChange = vi.fn();
    const { container } = render(
      <TooltipProvider>
        <ReleaseMetadata
          release={mockRelease}
          isEditable
          onSaveMetadata={onSaveMetadata}
          onSavePrimaryIsrc={onSavePrimaryIsrc}
          onCanvasStatusChange={onCanvasStatusChange}
        />
      </TooltipProvider>
    );
    await expectNoA11yViolations(container);

    await user.click(screen.getByRole('button', { name: /^Edit ISRC:/ }));
    const isrc = screen.getByRole('textbox', { name: 'Edit ISRC' });
    await user.clear(isrc);
    await user.type(isrc, 'us-rc1-76-07840{Enter}');
    await waitFor(() =>
      expect(onSavePrimaryIsrc).toHaveBeenCalledWith(
        mockRelease.id,
        'USRC17607840'
      )
    );

    await user.click(screen.getByRole('button', { name: /^Edit UPC:/ }));
    const upc = screen.getByRole('textbox', { name: 'Edit UPC' });
    await user.clear(upc);
    await user.type(upc, ' 987654321012 {Enter}');
    await waitFor(() =>
      expect(onSaveMetadata).toHaveBeenNthCalledWith(1, mockRelease.id, {
        upc: '987654321012',
        label: mockRelease.label,
      })
    );

    await user.click(screen.getByRole('button', { name: /^Edit Label:/ }));
    const label = screen.getByRole('textbox', { name: 'Edit Label' });
    await user.clear(label);
    await user.type(label, ' North Star Records {Enter}');
    await waitFor(() =>
      expect(onSaveMetadata).toHaveBeenNthCalledWith(2, mockRelease.id, {
        upc: '987654321012',
        label: 'North Star Records',
      })
    );

    await user.click(screen.getByRole('button', { name: 'Copy ISRC' }));
    expect(await navigator.clipboard.readText()).toBe(mockRelease.primaryIsrc);

    await user.click(screen.getByRole('button', { name: 'Has Video' }));
    const menu = await screen.findByRole('menu');
    await expectNoA11yViolations(menu);
    await user.click(screen.getByRole('menuitem', { name: 'Has Video' }));
    expect(onCanvasStatusChange).toHaveBeenCalledWith('uploaded');
  });

  it('keeps a rejected draft accessible until it is explicitly discarded', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <TooltipProvider>
        <ReleaseMetadata release={mockRelease} {...ErrorSavingLabel.args} />
      </TooltipProvider>
    );
    const trigger = screen.getByRole('button', { name: /^Edit Label:/ });
    await user.click(trigger);
    const label = screen.getByRole('textbox', { name: 'Edit Label' });
    await user.clear(label);
    await user.type(label, 'North Star Records{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not save release metadata'
    );
    expect(label).toHaveValue('North Star Records');
    expect(label).toHaveFocus();
    expect(label).toHaveAccessibleDescription(
      /Could not save release metadata/
    );
    await expectNoA11yViolations(container);
    await user.click(
      screen.getByRole('button', { name: 'Discard draft for Label' })
    );
    expect(screen.getByRole('button', { name: /^Edit Label:/ })).toHaveFocus();
    expect(
      screen.getByRole('button', { name: /^Edit Label:/ })
    ).toHaveTextContent('Independent');
    await expectNoA11yViolations(container);
  });
});

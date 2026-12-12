import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from './context-menu';

describe('ContextMenuContent placement', () => {
  it('opens below the pointer so a phone long-press stays on screen', async () => {
    // Radix's default opens right of the pointer and never shifts sideways,
    // which left a mid-screen long-press menu hanging off a phone's edge.
    render(
      <ContextMenu>
        <ContextMenuTrigger>
          <div data-testid='trigger-area'>Right click me</div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem>Share</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    );
    fireEvent.contextMenu(screen.getByTestId('trigger-area'));

    await waitFor(() => {
      expect(screen.getByRole('menu')).toHaveAttribute('data-side', 'bottom');
    });
  });
});

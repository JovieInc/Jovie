import { describe, expect, it, vi } from 'vitest';
import { preloadCommandPaletteChunk } from './command-palette-events';

const { loadPalette } = vi.hoisted(() => ({
  loadPalette: vi.fn(() => {
    throw new Error('palette chunk failed to load');
  }),
}));

vi.mock('./CmdKPalette', loadPalette);

/**
 * JOV-7650: the CommandPalette mount effect warms the Cmd+K chunk with a
 * fire-and-forget `void preloadCommandPaletteChunk()`. The warm-up must
 * settle quietly when the chunk cannot load.
 */
describe('preloadCommandPaletteChunk', () => {
  it('settles instead of surfacing an unhandled rejection when the palette chunk cannot load', async () => {
    await expect(preloadCommandPaletteChunk()).resolves.toBeUndefined();
    expect(loadPalette).toHaveBeenCalledOnce();
  });
});

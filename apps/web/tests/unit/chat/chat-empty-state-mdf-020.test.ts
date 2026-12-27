import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = path.resolve(__dirname, '../../..');

function read(rel: string): string {
  return readFileSync(path.join(webRoot, rel), 'utf8');
}

describe('MDF-020 chat empty-state regression', () => {
  it('pins the greeting just above the docked composer instead of centering in the void', () => {
    const chat = read('components/jovie/JovieChat.tsx');
    // `composer` keeps the greeting at intrinsic height and bottoms it above
    // the dock. `bottom` is the editorial-canvas mode: on a full-bleed region it
    // also applies `min-h-full`, which stretches the group and strands the
    // greeting at the top of the canvas — the exact regression JOV-7192 caught.
    expect(chat).toMatch(
      /alignAbove=\{\s*showHomeCanvas[\s\S]*?: 'composer'\s*\}/
    );
    expect(chat).not.toContain("alignAbove='center'");
  });

  it('tightens mobile bottom rhythm above the shell tab bar', () => {
    const layout = read('components/jovie/chat-layout.ts');
    const region = read(
      'components/jovie/components/ChatEmptyStateComposerRegion.tsx'
    );
    expect(layout).toContain('max-lg:pb-2');
    expect(region).toContain('max-lg:pb-2');
  });

  it('labels the in-composer Jovie mark and hides the vacant anchor slot', () => {
    const slot = read('components/jovie/components/ChatInputLeadingSlot.tsx');
    expect(slot).toContain("SimpleTooltip content='Jovie'");
    expect(slot).toContain("tone='muted'");
    expect(slot).toContain("!owned && 'invisible'");
  });
});

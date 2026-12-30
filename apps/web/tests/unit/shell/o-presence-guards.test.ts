/**
 * Guards for the O presence plan (slice 10). The plan's invariants are easy to
 * break from a distance: a new file that draws a second O, a second composer,
 * a second transport surface, or an Ovie O with ambient eyes in the shell.
 * Each guard has a pure half (the state machine over every input) and a source
 * half (the tree), and `scanJovieO` is itself proven against bad fixtures.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  IDLE_O_INPUTS,
  type OStateInputs,
  resolveOState,
} from '@/components/organisms/o-presence/o-state';

const webRoot = path.resolve(__dirname, '../../..');

const NOT_SOURCE = /\.(test|spec|stories)\.[tj]sx?$|\.d\.ts$/;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.next') continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.[tj]sx?$/.test(entry) && !NOT_SOURCE.test(entry))
      out.push(full);
  }
  return out;
}

const rel = (file: string) =>
  path.relative(webRoot, file).replaceAll('\\', '/');
const read = (file: string) => readFileSync(file, 'utf8');
const treeFiles = [
  ...sourceFiles(path.join(webRoot, 'components')),
  ...sourceFiles(path.join(webRoot, 'app')),
];
const filesWith = (needle: string | RegExp, files = treeFiles) =>
  files
    .filter(file => {
      const text = read(file);
      return typeof needle === 'string'
        ? text.includes(needle)
        : needle.test(text);
    })
    .map(rel)
    .sort();

/** Opening `<SidebarOPresence` tag only (not `SidebarOPresenceAccountFooter`). */
const SIDEBAR_O_PRESENCE_MOUNT = /<SidebarOPresence(?![A-Za-z0-9_])/;

/** Every combination of the machine's eight boolean inputs (256). */
const KEYS = Object.keys(IDLE_O_INPUTS) as (keyof OStateInputs)[];
const ALL_INPUTS: OStateInputs[] = Array.from(
  { length: 1 << KEYS.length },
  (_, bits) =>
    Object.fromEntries(
      KEYS.map((key, i) => [key, Boolean(bits & (1 << i))])
    ) as unknown as OStateInputs
);

describe('O guard: one O at rest in the shell', () => {
  it('resolves to exactly one anchor for every input, and idle rests in the sidebar', () => {
    expect(ALL_INPUTS).toHaveLength(256);
    for (const input of ALL_INPUTS) {
      const state = resolveOState(input);
      expect(['sidebar', 'composer', 'full-player']).toContain(state.anchor);
    }
    const rest = resolveOState(IDLE_O_INPUTS);
    expect(rest).toMatchObject({ id: 'S1', anchor: 'sidebar', mark: 'circle' });
  });

  it('keeps the O out of the sidebar only when another anchor owns it', () => {
    for (const input of ALL_INPUTS) {
      const state = resolveOState(input);
      // The sidebar ring is inert exactly when the full player owns the mark.
      expect(state.sidebarInert).toBe(state.anchor === 'full-player');
    }
  });

  it('mounts the sidebar O in one place and the composer O in one place', () => {
    // One owner file draws each anchor; a second file claiming either is a
    // second O at rest.
    expect(filesWith("data-sidebar-o-presence=''")).toEqual([
      'components/shell/SidebarOPresence.tsx',
    ]);
    expect(filesWith("data-o-anchor='composer'")).toEqual([
      'components/jovie/components/ChatInputLeadingSlot.tsx',
    ]);
    expect(filesWith(SIDEBAR_O_PRESENCE_MOUNT)).toEqual([
      'components/organisms/SidebarDockBridge.tsx',
    ]);
    expect(filesWith('<ChatInputLeadingSlot')).toEqual([
      'components/jovie/components/ChatInput.tsx',
    ]);
  });

  it('lets only the known mark owners import the O engines', () => {
    // A new file that draws JovieO or OStroke must be added here on purpose.
    // HeaderNav draws the public header's name, which folds into its own O on
    // scroll. It never mounts in the shell, so the shell still rests on one O.
    expect(filesWith(/from '@jovie\/ui\/brand(\/OStroke)?'/)).toEqual([
      'components/atoms/LogoLoader.tsx',
      'components/organisms/HeaderNav.tsx',
      'components/organisms/SkeletonLoaderO.tsx',
      'components/shell/SidebarONowPlayingMark.tsx',
      'components/shell/SidebarOPresence.tsx',
    ]);
  });
});

describe('O guard: one composer at a time', () => {
  it('never resolves a floating composer while a page composer is mounted', () => {
    for (const input of ALL_INPUTS) {
      const state = resolveOState(input);
      if (input.hasPageComposer && !input.audioActive && !input.canvasTransport)
        expect(state.id).toBe('S3');
      if (state.id === 'S4') expect(input.hasPageComposer).toBe(false);
    }
  });

  it('makes the floating composer unavailable whenever a page composer registers', () => {
    const provider = read(
      path.join(webRoot, 'components/organisms/o-presence/OPresenceProvider.ts')
    );
    expect(provider).toContain('const open = requested && !pageComposer;');
    expect(provider).toContain('available: !pageComposer');
    expect(provider).toContain('if (pageComposer) setRequested(false);');
    expect(
      read(
        path.join(
          webRoot,
          'components/organisms/o-presence/OFloatingComposer.tsx'
        )
      )
    ).toContain('if (!available || (!open && !leaving)) return null;');
  });

  it('renders the floating composer from one file and its ChatInput as compact only', () => {
    expect(filesWith('<OFloatingComposer')).toEqual([
      'components/organisms/SidebarDockBridge.tsx',
    ]);
    const floating = read(
      path.join(
        webRoot,
        'components/organisms/o-presence/OFloatingComposer.tsx'
      )
    );
    expect(floating).toMatch(/<ChatInput\b[^>]*?variant='compact'/s);
    // The page composer host wraps the chat page's own input, nothing else.
    expect(filesWith('<PageComposerHost')).toEqual([
      'components/jovie/JovieChatSections.tsx',
    ]);
  });
});

describe('O guard: one transport', () => {
  it('has the sidebar O or the full player as transport, never both', () => {
    for (const input of ALL_INPUTS) {
      const state = resolveOState(input);
      const transportActive = input.canvasTransport || input.audioActive;
      const fullOwns =
        input.canvasTransport || (input.audioActive && input.fullPlayerOpen);
      const sidebarTransport =
        state.anchor === 'sidebar' && !state.sidebarInert && input.audioActive;
      if (fullOwns) {
        expect(state.anchor).toBe('full-player');
        expect(sidebarTransport).toBe(false);
      } else if (transportActive) {
        expect(sidebarTransport).toBe(true);
      }
    }
  });

  it('draws the sidebar transport surface from one file', () => {
    // The persistent bar owns the full player's surfaces; the sidebar's mini
    // surface is SidebarOPresence alone (the old now-playing bridge is gone).
    expect(filesWith("data-shell-audio-surface='sidebar-compact'")).toEqual([]);
    expect(filesWith(/data-shell-audio-surface=\{player \?/)).toEqual([
      'components/shell/SidebarOPresence.tsx',
    ]);
    expect(
      existsSync(
        path.join(
          webRoot,
          'components/organisms/SidebarBottomNowPlayingBridge.tsx'
        )
      )
    ).toBe(false);
  });

  it('keeps the live sidebar from mounting any second now-playing card', () => {
    const live = treeFiles.filter(
      file =>
        !file.includes(`${path.sep}app${path.sep}exp${path.sep}`) &&
        !file.endsWith(path.join('shell', 'SidebarBottomNowPlaying.tsx')) &&
        !file.endsWith(path.join('shell', 'SidebarNowPlaying.tsx'))
    );
    // The Pen footer's 44px playback row is drawn by SidebarOPresence itself,
    // in place of the account row, so the O presence stays the one sidebar
    // transport. No other live file may mount it.
    expect(
      filesWith(/import[^;]*\bSidebarBottomNowPlaying(Bridge)?\b/, live)
    ).toEqual(['components/shell/SidebarOPresencePenAccount.tsx']);
  });
});

/** Opening tags of `<JovieO` with their attribute text; braces and quotes balanced. */
function jovieOTags(source: string): string[] {
  const tags: string[] = [];
  for (const match of source.matchAll(/<JovieO(?![A-Za-z0-9_])/g)) {
    let depth = 0;
    let quote = '';
    let i = (match.index ?? 0) + match[0].length;
    const start = i;
    for (; i < source.length; i++) {
      const c = source[i];
      if (quote) {
        if (c === quote) quote = '';
      } else if (c === '"' || c === "'" || c === '`') quote = c;
      else if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    tags.push(source.slice(start, i));
  }
  return tags;
}

const OV = /\bvariant=(?:'ov'|"ov"|\{\s*['"]ov['"]\s*\})/;
const STILL = /\bstill(?:\s|=\{\s*true\s*\}|=\{\s*\}|\/|$)/;
const isAmbientOv = (attrs: string) => OV.test(attrs) && !STILL.test(attrs);

/** Dynamic variants hide the literal, so a non-literal `variant=` also fails. */
const isUnprovenVariant = (attrs: string) =>
  /\bvariant=\{(?!\s*['"](?:jovie|ov)['"]\s*\})/.test(attrs) &&
  !STILL.test(attrs);

describe("O guard: no variant='ov' JovieO in the shell without still", () => {
  it('flags an ov O without still and passes still, jovie and default', () => {
    expect(
      jovieOTags("<JovieO variant='ov' size={20} />").some(isAmbientOv)
    ).toBe(true);
    expect(
      jovieOTags('<JovieO size={20} variant="ov" />').some(isAmbientOv)
    ).toBe(true);
    expect(jovieOTags("<JovieO variant={'ov'} />").some(isAmbientOv)).toBe(
      true
    );
    expect(jovieOTags("<JovieO variant='ov' still />").some(isAmbientOv)).toBe(
      false
    );
    expect(
      jovieOTags("<JovieO variant='ov' still={true} />").some(isAmbientOv)
    ).toBe(false);
    expect(jovieOTags("<JovieO variant='jovie' />").some(isAmbientOv)).toBe(
      false
    );
    expect(
      jovieOTags('<JovieO size={20} onX={() => 1} />').some(isAmbientOv)
    ).toBe(false);
    expect(jovieOTags('<JovieO variant={v} />').some(isUnprovenVariant)).toBe(
      true
    );
    expect(
      jovieOTags('<JovieO variant={v} still />').some(isUnprovenVariant)
    ).toBe(false);
  });

  it('draws no ambient-eyes Ovie O anywhere in the shell tree', () => {
    const shell = treeFiles.filter(file => {
      const r = rel(file);
      return (
        r.startsWith('components/shell/') ||
        r.startsWith('components/organisms/') ||
        r.startsWith('components/jovie/') ||
        r.startsWith('components/atoms/') ||
        r.startsWith('app/app/')
      );
    });
    const offenders = shell.flatMap(file =>
      jovieOTags(read(file))
        .filter(attrs => isAmbientOv(attrs) || isUnprovenVariant(attrs))
        .map(() => rel(file))
    );
    expect(offenders).toEqual([]);
  });
});

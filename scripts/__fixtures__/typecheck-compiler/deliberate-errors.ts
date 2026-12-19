// Deliberate type errors (JOV-8258). The typecheck-compiler contract test asserts the
// pinned native checker reports exactly these, so a checker that silently
// exits 0 can never pass as green. Do not fix them.
interface Artist {
  name: string;
  followers: number;
}

export const wrongType: number = 'not a number';

export const missingField: Artist = { name: 'Tim' };

export function unknownProperty(artist: Artist): string {
  return artist.handle;
}

export function wrongArgument(artist: Artist): void {
  unknownProperty(artist.name);
}

export const implicitAny = (value) => value;

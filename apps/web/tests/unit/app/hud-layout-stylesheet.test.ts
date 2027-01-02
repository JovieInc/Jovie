import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = resolve(__dirname, '../../..');
const read = (path: string) => readFileSync(resolve(webRoot, path), 'utf8');

describe('/hud stylesheet', () => {
  it('loads the app stylesheet, because the global one skips admin components', () => {
    expect(read('app/globals.css')).toContain(
      '@source not "../components/features/admin";'
    );
    expect(read('styles/system-b-app.css')).toContain(
      '@source "../components/features/admin";'
    );
    expect(read('app/hud/layout.tsx')).toContain(
      "import '../../styles/system-b-app.css';"
    );
  });
});

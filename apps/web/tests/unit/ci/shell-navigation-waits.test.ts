import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const directory = resolve(__dirname, '../../e2e');
const specs = readdirSync(directory).filter(file => file.endsWith('.spec.ts'));
const navigation =
  /sidebar|shell-nav|shell-route|shell-control|shell-main-plane|responsive-navigation|audio-dock/;

for (const file of specs) {
  const source = readFileSync(resolve(directory, file), 'utf8');
  if (!navigation.test(file) && !source.includes('configureShellNavigation('))
    continue;

  it(`${file} uses the shared motion and retry policy and waits on state`, () => {
    expect(source).toContain('configureShellNavigation(');
    expect(source).not.toMatch(/\.waitForTimeout\(|\bretries:\s*[1-9]/);
    expect(source).not.toMatch(
      /(?:await|resolve\s*=>)\s+(?:new Promise\()?requestAnimationFrame\(?/
    );
  });
}

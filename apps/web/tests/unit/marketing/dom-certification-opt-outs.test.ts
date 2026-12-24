import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = path.resolve(__dirname, '../../..');
const roots = ['app', 'components', 'data', 'lib', '../../packages/ui'].map(
  root => path.resolve(webRoot, root)
);

/** Every place that hides itself from the rendered page checks. */
function findOptOuts(): string[] {
  return roots.flatMap(root =>
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter(
        entry =>
          entry.isFile() &&
          /\.(?:[jt]sx?|mdx?|html)$/.test(entry.name) &&
          !/\/(?:node_modules|dist)(?:\/|$)/.test(entry.parentPath)
      )
      .flatMap(entry => {
        const file = path.join(entry.parentPath, entry.name);
        const lines = readFileSync(file, 'utf8').split('\n');
        return lines.flatMap((line, index) =>
          /data-dom-certification|domCertification/.test(line)
            ? [`${path.relative(webRoot, file)}: ${lines[index - 1]?.trim()}`]
            : []
        );
      })
  );
}

describe('rendered page check opt-outs', () => {
  it('are only the homepage mockup stages, so new surfaces stay checked', () => {
    expect(findOptOuts()).toEqual([
      "components/homepage/HomepageEditorial.tsx: className='hv3-stage hv3-stage--hero'",
      "components/homepage/HomepageEditorial.tsx: className='hv3-stage hv3-stage--profile'",
      "components/homepage/HomepageEditorial.tsx: className='hv3-stage hv3-stage--releases hv3-frame'",
    ]);
  });
});

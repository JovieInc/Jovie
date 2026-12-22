import { fileURLToPath } from 'node:url';
import { tsImport } from 'tsx/esm/api';

export const passage = await tsImport(
  '../../apps/web/lib/synthetic/passage-token.ts',
  {
    parentURL: import.meta.url,
    tsconfig: fileURLToPath(
      new URL('../../apps/web/tsconfig.json', import.meta.url)
    ),
  }
);

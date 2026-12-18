import { fileURLToPath } from 'node:url';
import { tsImport } from 'tsx/esm/api';

export const { extractProductionAuthOtp, waitForProductionAuthOtp } =
  await tsImport('../../apps/web/lib/synthetic/production-auth-otp.ts', {
    parentURL: import.meta.url,
    tsconfig: fileURLToPath(
      new URL('../../apps/web/tsconfig.json', import.meta.url)
    ),
  });

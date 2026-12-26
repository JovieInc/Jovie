import { createRequire } from 'module';

const require = createRequire(import.meta.url);

export const adminActionAliases = [
  {
    find: '@/app/app/(shell)/admin/platform-connections/actions',
    replacement: require.resolve('./platform-connections-actions-mock.ts'),
  },
  {
    find: '@/app/app/(shell)/admin/actions',
    replacement: require.resolve('./admin-actions-mock.ts'),
  },
];

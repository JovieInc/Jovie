import { createRequire } from 'module';

const require = createRequire(import.meta.url);

export const adminActionAliases = [
  {
    find: '@/lib/admin/page-access',
    replacement: require.resolve('../lib/admin/page-access.ts'),
    customResolver: (updatedId: string, importer?: string) =>
      importer
        ?.split('?')[0]
        .replaceAll('\\', '/')
        .endsWith('/app/app/(shell)/admin/platform-connections/page.tsx')
        ? require.resolve('./platform-connections-page-mock.ts')
        : updatedId,
  },
  {
    find: './platform-connections-data',
    replacement: require.resolve('./platform-connections-page-mock.ts'),
  },
  {
    find: '@/app/app/(shell)/admin/platform-connections/actions',
    replacement: require.resolve('./platform-connections-actions-mock.ts'),
  },
  {
    find: '@/app/app/(shell)/admin/actions',
    replacement: require.resolve('./admin-actions-mock.ts'),
  },
];

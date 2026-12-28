import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';
import { getLinkSafetyListDate } from '@/lib/services/link-safety';
import { SettingsIntegrationsPage } from '../../settings/connectors/SettingsIntegrationsPage';
import SettingsLayout from '../../settings/layout';

export const runtime = 'nodejs';
export default async function OperatorIntegrationsPage() {
  await requireCurrentAdminPageAccess();
  const publishedAt = await getLinkSafetyListDate();
  return (
    <SettingsLayout>
      <SettingsIntegrationsPage route='/app/ov/integrations' />
      <p className='text-xs text-secondary-token'>
        Website checks · PhishDestroy (MIT) ·{' '}
        {publishedAt
          ? `List published ${publishedAt}`
          : 'List unavailable. New links stay private.'}
      </p>
    </SettingsLayout>
  );
}

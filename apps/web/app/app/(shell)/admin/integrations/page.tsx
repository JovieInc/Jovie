import { WebsiteCheckStatus } from '@/features/admin/WebsiteCheckStatus';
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
      <WebsiteCheckStatus publishedAt={publishedAt} />
    </SettingsLayout>
  );
}

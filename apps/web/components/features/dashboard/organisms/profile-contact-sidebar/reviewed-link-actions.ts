import type {
  PreviewPanelData,
  PreviewPanelLink,
} from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import { fetchWithTimeout } from '@/lib/queries';
import type { DetectedLink } from '@/lib/utils/platform-detection';

export async function confirmLinkOnServer(
  profileId: string,
  link: DetectedLink,
  expectedVersion?: number
): Promise<{ linkId: string; version: number; publicUrl?: string }> {
  return fetchWithTimeout<{
    linkId: string;
    version: number;
    publicUrl?: string;
  }>('/api/chat/confirm-link', {
    method: 'POST',
    timeout: 16_000,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      profileId,
      platform: link.platform.id,
      url: link.originalUrl,
      normalizedUrl: link.normalizedUrl,
      ...(link.platform.id === 'website' && {
        displayText: link.suggestedTitle.trim() || undefined,
        requestId: crypto.randomUUID(),
      }),
      expectedVersion,
    }),
  });
}

export function reviewedLinkActions(
  profileId: string | undefined,
  current: () => PreviewPanelData | null | undefined,
  epoch: () => number | null,
  patchPreviewData: (
    update: (data: PreviewPanelData) => PreviewPanelData
  ) => void
) {
  async function saveReviewedLink(link: DetectedLink) {
    const started = epoch();
    if (!profileId || started === null) throw new Error('No active page');
    const website = link.platform.id === 'website';
    if (
      !website &&
      current()?.links.some(item => item.platform === link.platform.id)
    ) {
      throw new Error('Platform already added');
    }
    const saved = await confirmLinkOnServer(profileId, link);
    if (!saved.linkId || (website && !saved.publicUrl))
      throw new Error('Save not confirmed');
    if (epoch() !== started) return;
    patchPreviewData(data => ({
      ...data,
      links: [
        ...data.links,
        {
          id: saved.linkId,
          platform: link.platform.id,
          url: saved.publicUrl ?? link.normalizedUrl,
          title:
            link.suggestedTitle.trim() || new URL(link.normalizedUrl).hostname,
          isVisible: true,
          version: saved.version,
        },
      ],
    }));
  }

  async function renameWebsite(link: PreviewPanelLink, title: string) {
    const started = epoch();
    if (!profileId || started === null) return;
    const saved = await fetchWithTimeout<{ version: number }>(
      '/api/dashboard/social-links',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId,
          linkId: link.id,
          action: 'accept',
          displayText: title,
          expectedVersion: link.version,
        }),
      }
    );
    if (epoch() !== started) return;
    patchPreviewData(data => ({
      ...data,
      links: data.links.map(item =>
        item.id === link.id ? { ...item, title, version: saved.version } : item
      ),
    }));
  }
  return { saveReviewedLink, renameWebsite };
}

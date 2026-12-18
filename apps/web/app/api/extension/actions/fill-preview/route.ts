import type { ExtensionFillPreviewRequest } from '@jovie/extension-contracts';
import { z } from 'zod';
import { withSessionContext } from '@/lib/auth/session';
import { buildExtensionFillPreview } from '@/lib/extensions/fill-preview';
import {
  extensionPreflight,
  withExtensionResponse,
} from '@/lib/extensions/http';
import { sanitizeExtensionPageUrl } from '@/lib/extensions/page-url';
import { parseJsonBody } from '@/lib/http/parse-json';

const requestSchema = z.object({
  workflowId: z.enum([
    'distrokid_release_form',
    'awal_release_form',
    'kosign_work_form',
  ]),
  entityId: z.string().min(1),
  entityKind: z.literal('release'),
  pageUrl: z.string(),
  pageTitle: z.string().nullable().optional(),
  pageVariant: z.string().nullable(),
  availableTargets: z.array(
    z.object({
      targetId: z.string().min(1),
      targetKey: z.string().min(1),
      targetLabel: z.string().min(1),
      currentValue: z.string().nullable(),
      groupIndex: z.number().int().min(0).optional(),
    })
  ),
});

export async function OPTIONS(request: Request) {
  return extensionPreflight(request, 'POST');
}

export async function POST(request: Request) {
  return withExtensionResponse(
    request,
    'POST',
    'Unable to load extension fill preview.',
    async ({ headers, json, error }) => {
      const parsedBody = await parseJsonBody(request, {
        route: 'POST /api/extension/actions/fill-preview',
        headers,
        redactParseErrors: true,
      });
      if (!parsedBody.ok) return parsedBody.response;

      const validation = requestSchema.safeParse(parsedBody.data);
      if (!validation.success)
        return error(400, 'Invalid fill preview payload');

      const pageUrl = sanitizeExtensionPageUrl(validation.data.pageUrl);
      if (!pageUrl) return error(400, 'Invalid page URL');
      const body = {
        ...validation.data,
        pageUrl: pageUrl.href,
      } as ExtensionFillPreviewRequest;

      return withSessionContext(
        async ({ profile }) => {
          if (!profile) return error(404, 'Profile not found');

          const preview = await buildExtensionFillPreview(body, profile.id);
          return preview ? json(preview) : error(404, 'Release not found');
        },
        { requireProfile: false }
      );
    }
  );
}

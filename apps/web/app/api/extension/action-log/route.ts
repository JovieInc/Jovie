import { z } from 'zod';
import { withSessionContext } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { chatAuditLog } from '@/lib/db/schema/chat';
import {
  extensionPreflight,
  withExtensionResponse,
} from '@/lib/extensions/http';
import { sanitizeExtensionPageUrl } from '@/lib/extensions/page-url';
import { parseJsonBody } from '@/lib/http/parse-json';

const requestSchema = z
  .object({
    action: z.enum(['insert', 'copy', 'sync', 'open', 'preview']).optional(),
    workflowId: z
      .enum(['distrokid_release_form', 'awal_release_form', 'kosign_work_form'])
      .optional(),
    operation: z.enum(['preview', 'apply', 'undo', 'open']).optional(),
    entityId: z.string().min(1),
    entityKind: z.enum(['profile', 'release', 'tourDate']),
    fieldId: z.string().min(1).optional(),
    pageUrl: z.string(),
    pageTitle: z.string().nullable().optional(),
    result: z.enum(['pending', 'succeeded', 'failed']),
    appliedCount: z.number().int().min(0).optional(),
    failedTargets: z.array(z.string().min(1)).optional(),
  })
  .refine(body => body.action || body.operation, {
    message: 'Action or operation is required',
  });

export async function OPTIONS(request: Request) {
  return extensionPreflight(request, 'POST');
}

export async function POST(request: Request) {
  return withExtensionResponse(
    request,
    'POST',
    'Unable to write extension action log.',
    async ({ headers, json, error }) => {
      const parsedBody = await parseJsonBody(request, {
        route: 'POST /api/extension/action-log',
        headers,
        redactParseErrors: true,
      });
      if (!parsedBody.ok) return parsedBody.response;

      const validation = requestSchema.safeParse(parsedBody.data);
      if (!validation.success) return error(400, 'Invalid action log payload');
      const body = validation.data;
      const pageUrl = sanitizeExtensionPageUrl(body.pageUrl);
      if (!pageUrl) return error(400, 'Invalid page URL');
      const operation = body.operation ?? body.action ?? 'open';

      return withSessionContext(async ({ user, profile }) => {
        if (!profile) return error(404, 'Profile not found');

        const [created] = await db
          .insert(chatAuditLog)
          .values({
            userId: user.id,
            creatorProfileId: profile.id,
            action: `extension_${operation}_${body.result}`,
            field: body.fieldId ?? operation,
            previousValue: null,
            newValue: `${body.entityKind}:${body.entityId}`,
            metadata: {
              source: 'chrome_extension',
              pageUrl: pageUrl.href,
              pageTitle: body.pageTitle ?? null,
              entityKind: body.entityKind,
              workflowId: body.workflowId ?? null,
              operation,
              appliedCount: body.appliedCount ?? null,
              failedTargets: body.failedTargets ?? [],
            },
          })
          .returning({ id: chatAuditLog.id });

        return json({ ok: true, actionId: created.id });
      });
    }
  );
}

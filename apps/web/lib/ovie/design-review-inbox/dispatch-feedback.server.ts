import 'server-only';

// api-budget: github-app-core 20/hr - founder design review feedback posts one REST comment per annotation send
import { createGitHubClient } from '@jovie/api-client';
import { env } from '@/lib/env-server';
import { resolveJovieBotGithubWriteToken } from '@/lib/github/hud-token.server';
import { linearGraphql } from '@/lib/ovie/linear-coordination-live';
import { OVIE_GITHUB_REPOSITORY } from '@/lib/ovie/mcp/founder-work';
import type {
  DesignReviewFeedbackDelivery,
  DesignReviewInboxItem,
} from './contract';
import {
  type DesignReviewFeedbackDraft,
  formatDesignReviewFeedbackMarkdown,
} from './format-feedback';

const LINEAR_COMMENT = `mutation DesignReviewFeedback($issueId: String!, $body: String!) {
  commentCreate(input: { issueId: $issueId, body: $body }) {
    success
    comment { id url }
  }
}`;

export async function dispatchDesignReviewFeedback({
  item,
  draft,
  origin,
}: {
  readonly item: DesignReviewInboxItem;
  readonly draft: DesignReviewFeedbackDraft;
  readonly origin: string;
}): Promise<DesignReviewFeedbackDelivery> {
  const body = formatDesignReviewFeedbackMarkdown(item, draft, origin);
  const delivery: DesignReviewFeedbackDelivery = {
    linear: 'skipped',
    pr: 'skipped',
  };

  let next = { ...delivery };

  if (env.LINEAR_API_KEY) {
    try {
      const { commentCreate } = await linearGraphql<{
        commentCreate: {
          success: boolean;
          comment: { id: string; url: string | null } | null;
        };
      }>(LINEAR_COMMENT, { issueId: item.linear.issueId, body });
      if (commentCreate.success && commentCreate.comment) {
        next = {
          ...next,
          linear: 'sent',
          linearCommentId: commentCreate.comment.id,
        };
      } else {
        next = { ...next, linear: 'failed' };
      }
    } catch {
      next = { ...next, linear: 'failed' };
    }
  }

  if (item.pr) {
    const token = await resolveJovieBotGithubWriteToken();
    if (!token) {
      if (next.pr === 'skipped' && next.linear !== 'sent') {
        next = { ...next, pr: 'failed' };
      }
    } else {
      try {
        const [owner, repo] = OVIE_GITHUB_REPOSITORY.split('/');
        const installationId = env.JOVIE_BOT_INSTALLATION_ID?.trim();
        const github = createGitHubClient({
          token,
          credential: installationId
            ? `app-installation:${installationId}`
            : undefined,
        });
        const response = await github.rest(
          'POST',
          `repos/${owner}/${repo}/issues/${item.pr.number}/comments`,
          { body }
        );
        if (response.status < 200 || response.status >= 300) {
          next = { ...next, pr: 'failed' };
        } else {
          const json = response.json() as { html_url?: string };
          next = {
            ...next,
            pr: 'sent',
            prCommentUrl: json.html_url,
          };
        }
      } catch {
        next = { ...next, pr: 'failed' };
      }
    }
  }

  return next;
}

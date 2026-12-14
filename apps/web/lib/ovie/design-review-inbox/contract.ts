import type {
  ReviewInboxPin,
  ReviewInboxStroke,
} from '@/lib/ovie/review-inbox/contract';

export const DESIGN_REVIEW_FEEDBACK_CONTRACT =
  'jovie.design-review-feedback/v1' as const;

export type DesignReviewCaptureViewport = 'desktop' | 'mobile';

/** One code-rendered screen waiting for founder annotation. */
export interface DesignReviewInboxItem {
  readonly id: string;
  readonly title: string;
  readonly route: string;
  readonly viewport: DesignReviewCaptureViewport;
  readonly captureLabel: string;
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly contentDigest: string;
  readonly revision: string;
  readonly capturedAt: string;
  readonly source: 'pr-visual-review' | 'storybook';
  readonly linear: {
    readonly identifier: string;
    readonly issueId: string;
    readonly url: string;
  };
  readonly pr: {
    readonly number: number;
    readonly url: string;
    readonly headSha: string;
  } | null;
}

export interface DesignReviewFeedbackBody {
  readonly contract: typeof DESIGN_REVIEW_FEEDBACK_CONTRACT;
  readonly itemId: string;
  readonly actionId: string;
  readonly pins: readonly Omit<ReviewInboxPin, 'author'>[];
  readonly strokes: readonly Omit<ReviewInboxStroke, 'author'>[];
  readonly notes?: string;
}

export interface DesignReviewFeedbackDelivery {
  readonly linear: 'sent' | 'skipped' | 'failed';
  readonly pr: 'sent' | 'skipped' | 'failed';
  readonly linearCommentId?: string;
  readonly prCommentUrl?: string;
}

export interface DesignReviewFeedbackReceipt {
  readonly contract: typeof DESIGN_REVIEW_FEEDBACK_CONTRACT;
  readonly actionId: string;
  readonly itemId: string;
  readonly ack: true;
  readonly delivery: DesignReviewFeedbackDelivery;
  readonly duplicate?: boolean;
}

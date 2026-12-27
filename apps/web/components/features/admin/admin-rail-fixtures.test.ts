import { describe, expect, it } from 'vitest';
import { adminRailCases, adminRailFixtures } from './admin-rail-fixtures';

describe('Admin rail examples', () => {
  it.each(adminRailCases)(
    'keeps %s examples synthetic and undecided',
    variant => {
      const records = adminRailFixtures(variant);
      const data = JSON.stringify(records);
      for (const [url] of data.matchAll(/https?:\/\/[^"\s]+/g)) {
        expect(new URL(url).hostname).toMatch(/\.invalid$/);
      }
      for (const [, host] of data.matchAll(/@([a-z0-9.-]+)/gi)) {
        expect(host).toMatch(/\.invalid$/);
      }
      expect(records.certification.decision.currentDecision).toBeNull();
      expect(records.certification.decision.evidenceDigest).toBe(
        records.review.decisionEvidenceDigest
      );
      expect(records.outbound.approval.approvedAt).toBeNull();
      expect(records.creator.claimToken).toBeNull();
    }
  );

  it('exercises a long unbroken name for each kind', () => {
    const r = adminRailFixtures('long');
    for (const title of [
      r.creator.displayName,
      r.user.name,
      r.contact.displayName,
      r.feedback.user.name,
      r.outbound.name,
      r.review.title,
      r.shipping.title,
      r.certification.subject.title,
      r.task.title,
    ]) {
      expect(title).toMatch(/\S{120}/);
    }
  });

  it('separates measured zeroes from unavailable data', () => {
    const full = adminRailFixtures('full');
    const fresh = adminRailFixtures('new');
    expect(full.evidence?.coverage.rejected).toBe(0);
    expect(fresh.evidence).toBeNull();
    expect(full.user.socialLinks).toHaveLength(3);
    expect(fresh.user.socialLinks).toBeUndefined();
    expect(fresh.creatorContact.socialLinks).toEqual([]);
    expect(fresh.feedback.context).toEqual({});
    expect(fresh.outbound.message).toBeNull();
    expect(fresh.review.media).toEqual([]);
    expect(fresh.certification.history).toEqual([]);
    expect(fresh.shipping.prUrl).toBeNull();
    expect(fresh.task.attempt).toBeNull();
  });
});

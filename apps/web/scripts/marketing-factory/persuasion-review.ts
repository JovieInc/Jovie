import { buildFactoryPageRecord } from './page-record';
import { artifactOf, judge, type StageContext } from './stage-kit';

export function reviewPersuasion(
  ctx: StageContext,
  copyProducer: string | undefined
) {
  const persuasion = artifactOf(ctx, 'persuasion');
  return judge(ctx, {
    rubric: 'red-team',
    tier: 'flagship',
    producerModel: copyProducer,
    instruction:
      'Find any sentence the CLAIMS do not support. List each in unsupportedClaims. Fail if the rendered page sections and copy do not fulfill any section-routed persuasion job, if the Jovie differentiator is missing, or if the page copy and proof violate the stated market scope.',
    subject: {
      market: persuasion.classification,
      differentiator: persuasion.differentiator,
      requiredJobs: persuasion.requiredJobs.filter(
        job => job.routed === 'section'
      ),
      page: buildFactoryPageRecord(ctx, null).record,
      claims: artifactOf(ctx, 'truth').claims,
      copy: artifactOf(ctx, 'copy').slots,
      proof: artifactOf(ctx, 'proof'),
    },
  });
}

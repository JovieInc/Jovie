import {
  formatBuilderMetadataBlock,
  inferBuilderFromEnv,
} from './agent-pr-review.mjs';

/** Builder stamp for `pnpm pr:open` draft bodies (JOV-18433). */
export function builderMetadataSection() {
  const builder = inferBuilderFromEnv();
  return builder?.model ? formatBuilderMetadataBlock(builder).trimEnd() : '';
}

/** @param {string[]} out */
export function appendAgentPrBuilderMetadata(out) {
  const section = builderMetadataSection();
  if (section) out.push(section);
}

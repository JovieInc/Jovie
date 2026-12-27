import { isDeepStrictEqual } from 'node:util';

export function sameMeasurementScope(a, b) {
  return Boolean(
    a &&
      b &&
      a.schema === 'product-crawl-original-scope/v1' &&
      a.sourceSha === b.sourceSha &&
      isDeepStrictEqual(a.target, b.target) &&
      a.targetKey === b.targetKey &&
      isDeepStrictEqual(a.config, b.config)
  );
}

export function mergeProducerScopes(receipts) {
  const first = receipts[0]?.producerScope;
  if (
    !first ||
    receipts.some(
      r =>
        !sameMeasurementScope(first, r.producerScope) ||
        !isDeepStrictEqual(first.invocation, r.producerScope.invocation)
    )
  )
    return null;
  return { ...first, shard: { index: 0, count: receipts.length } };
}

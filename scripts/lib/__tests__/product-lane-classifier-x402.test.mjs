import { describe, expect, it } from 'vitest';
import {
  classifyProductLanes,
  ProductLaneClassificationError,
} from '../product-lane-classifier.mjs';

describe('x402 artist-resource proxy lane', () => {
  it('routes the reference config and its README through operations, nothing else in that directory', () => {
    const receipt = classifyProductLanes([
      'workers/x402-artist-resource-proxy/wrangler.example.jsonc',
      'workers/x402-artist-resource-proxy/README.md',
    ]);
    expect(receipt.selectedLanes).toEqual(['operations']);
    expect(() =>
      classifyProductLanes(['workers/x402-artist-resource-proxy/src/index.ts'])
    ).toThrow(ProductLaneClassificationError);
  });
});

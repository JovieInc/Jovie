import assert from 'node:assert/strict';
import { isJavaScriptHeapExhaustion } from '../typecheck-scripts.mjs';

assert.ok(
  isJavaScriptHeapExhaustion(
    'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory'
  )
);
assert.ok(
  !isJavaScriptHeapExhaustion('error TS2322: Type string is not assignable')
);

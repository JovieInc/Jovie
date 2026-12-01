import {
  closeSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import type { RelationshipArtist } from '../lib/leads/existing-relationships';
import {
  relationshipBatchInput,
  updateRelationshipBatch,
} from '../lib/leads/relationship-batch';

const registry = new URL(
  '../lib/leads/relationship-batch-registry.json',
  import.meta.url
);
function readBatchMetadata(): unknown {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    throw new Error('Invalid relationship batch JSON');
  }
}

const parsed = relationshipBatchInput.safeParse(readBatchMetadata());
if (!parsed.success) {
  throw new Error('Invalid relationship batch metadata');
}

const pending = new URL(`${registry.href}.pending`);
const descriptor = openSync(pending, 'wx');
let published = false;
try {
  const previous = JSON.parse(
    readFileSync(registry, 'utf8')
  ) as RelationshipArtist[];
  const updated = updateRelationshipBatch(parsed.data, previous);
  const added = updated.length - previous.length;
  if (added > 0) {
    writeFileSync(descriptor, `${JSON.stringify(updated, null, 2)}\n`);
    renameSync(pending, registry);
    published = true;
  }
  console.log(`Recorded ${added} relationship candidates`);
} finally {
  closeSync(descriptor);
  if (!published) unlinkSync(pending);
}

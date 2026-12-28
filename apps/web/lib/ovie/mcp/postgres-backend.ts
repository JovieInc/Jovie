import { operatingRows } from '@/lib/db/ovie-operating-rows';
import {
  compareAndSetOperatingRecords,
  listOperatingRecords,
} from '@/lib/db/ovie-record-archive';
import { OVIE_MCP_INDEX_CAP, type RecordBackend } from './store';

export { OVIE_OPERATING_KV_ROW_BUDGET_BYTES } from '@/lib/db/ovie-operating-rows';

export function postgresRecordBackend(): RecordBackend {
  const backend: RecordBackend = {
    ...operatingRows,
    compareAndSetWithRecords: compareAndSetOperatingRecords,
    listRecords: listOperatingRecords,
    async lpush(key, value) {
      const current = await backend.get(key);
      const list = Array.isArray(current) ? current.map(String) : [];
      await backend.set(key, [value, ...list].slice(0, OVIE_MCP_INDEX_CAP));
    },
    async lrange(key, start, stop) {
      const current = await backend.get(key);
      const all = Array.isArray(current) ? current.map(String) : [];
      const end = stop < 0 ? all.length : stop + 1;
      return all.slice(start, end);
    },
  };
  return backend;
}

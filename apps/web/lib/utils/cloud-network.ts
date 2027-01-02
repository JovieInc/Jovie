import ipaddr from 'ipaddr.js';
import ranges from './cloud-ranges.gen.json';

// Match the sorted, disjoint intervals from scripts/refresh-cloud-ranges.py.
// Never store a caller's address or make a lookup over the network.
export function cloudNetwork(ip: string): string | undefined {
  if (!ipaddr.isValid(ip)) return;
  const key = ipaddr
    .process(ip)
    .toByteArray()
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
  const blocks = ranges[key.length === 8 ? '4' : '6'];
  let low = 0;
  let high = blocks.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const [start, end] = blocks[mid];
    if (key < start) high = mid;
    else if (key > end) low = mid + 1;
    else return start;
  }
}

import { totalmem } from 'node:os';

export function vitestBudget(cpus, memoryMiB) {
  if (
    !Number.isSafeInteger(cpus) ||
    cpus < 1 ||
    !Number.isFinite(memoryMiB) ||
    memoryMiB <= 0
  ) {
    throw new Error('JOV-INV-049: Invalid Vitest runner capacity');
  }
  const reserve = Math.min(4096, Math.ceil(memoryMiB / 3));
  const available = Math.floor(memoryMiB - reserve);
  const heap = Math.min(2048, available - 512);
  if (heap < 1024) throw new Error('Insufficient memory for a Vitest fork');
  return {
    workers: Math.min(cpus, Math.floor(available / (heap + 512))),
    heap,
  };
}

if (import.meta.main) {
  const bytes = Math.min(totalmem(), process.constrainedMemory() || Infinity);
  const { workers, heap } = vitestBudget(
    Number(process.argv[2]),
    bytes / 2 ** 20
  );
  console.log(`${workers} ${heap}`);
}

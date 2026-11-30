import { AsyncLocalStorage } from 'node:async_hooks';

type DbWorkload = 'interactive' | 'maintenance';
const operationDeadline = new AsyncLocalStorage<{
  deadline: number;
  workload: DbWorkload;
}>();

export class QueryTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QueryTimeoutError';
  }
}

export const DB_DEADLINES = {
  interactive: {
    totalMs: 5_000,
    acquisitionMs: 2_000,
    sqlMs: 8_000,
    lockMs: 1_000,
    cleanupMs: 500,
  },
  maintenance: {
    totalMs: 15_000,
    acquisitionMs: 15_000,
    sqlMs: 8_000,
    lockMs: 2_000,
    cleanupMs: 1_000,
  },
} as const;

export function currentDbDeadline(): number | undefined {
  return operationDeadline.getStore()?.deadline;
}

export function currentDbWorkload(): DbWorkload {
  return operationDeadline.getStore()?.workload ?? 'interactive';
}

export async function withDbDeadline<T>(
  deadline: number,
  operation: () => PromiseLike<T>,
  workload: DbWorkload = 'interactive'
): Promise<T> {
  const parent = operationDeadline.getStore();
  return operationDeadline.run(
    {
      deadline: Math.min(deadline, parent?.deadline ?? Infinity),
      workload: parent?.workload ?? workload,
    },
    async () => operation()
  );
}

export function remainingDbTime(deadline: number, phase: string): number {
  const remaining = Math.floor(deadline - performance.now());
  if (remaining <= 0)
    throw new QueryTimeoutError(`Database ${phase} deadline exceeded`);
  return remaining;
}

export async function boundDbWait<T>(
  work: Promise<T>,
  deadline: number,
  phase: string,
  onTimeout: (error: QueryTimeoutError) => void,
  cleanupDeadline?: Promise<number>
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settled = false;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        const expire = () => {
          settled = true;
          const error = new QueryTimeoutError(
            `Database ${phase} deadline exceeded`
          );
          reject(error);
          onTimeout(error);
        };
        const arm = (cutoff: number) => {
          clearTimeout(timer);
          timer = setTimeout(
            expire,
            Math.max(0, Math.floor(cutoff - performance.now()))
          );
        };
        arm(deadline);
        void cleanupDeadline?.then(cutoff => {
          if (!settled && cutoff < deadline) arm(cutoff);
        });
      }),
    ]);
  } finally {
    settled = true;
    clearTimeout(timer);
  }
}

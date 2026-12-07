import { randomUUID } from 'node:crypto';
import { link, mkdir, open, readFile, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** @template T @param {string} destination @param {T} value */
export async function atomicPersist(destination, value) {
  const directory = dirname(destination);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, `.${randomUUID()}.tmp`);
  try {
    const handle = await open(temporary, 'wx', 0o600);
    try {
      await handle.writeFile(`${JSON.stringify(value)}\n`, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await link(temporary, destination);
    return { status: 'created', path: destination, value };
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    return {
      status: 'duplicate',
      path: destination,
      value: JSON.parse(await readFile(destination, 'utf8')),
    };
  } finally {
    await unlink(temporary).catch(error => {
      if (error?.code !== 'ENOENT') throw error;
    });
  }
}

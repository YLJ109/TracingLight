import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';

interface Execution {
  key: string;
  assertCurrent: () => void;
}

export const gradingExecution = new AsyncLocalStorage<Execution>();

// A lease takeover keeps the same logical run. An explicit retry has a new key.
export function workerRequestId(payload: unknown) {
  const execution = gradingExecution.getStore();
  if (!execution) return undefined;
  execution.assertCurrent();
  const bytes = createHash('sha256').update(JSON.stringify([execution.key, payload])).digest();
  bytes[6] = (bytes[6] & 15) | 0x80;
  bytes[8] = (bytes[8] & 63) | 0x80;
  return bytes.toString('hex', 0, 16).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

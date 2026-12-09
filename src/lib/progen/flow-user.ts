import { AsyncLocalStorage } from 'node:async_hooks';

export type FlowUser = { userId: string };

const store = new AsyncLocalStorage<FlowUser>();

// src/config/data-root.ts is also bundled for the browser, so it reads the
// current customer through this hook instead of importing node:async_hooks.
(globalThis as { __progenFlowUserId?: () => string | undefined }).__progenFlowUserId = () =>
  store.getStore()?.userId;

/** Runs a request (and every timer or promise it starts) as one proGen customer. */
export const runAsFlowUser = <T>(user: FlowUser, run: () => T): T => store.run(user, run);

export const currentFlowUser = (): FlowUser | undefined => store.getStore();

/** Fails closed: hosted Flow never touches data without knowing whose it is. */
export function requireFlowUserId(): string {
  const user = store.getStore();
  if (!user) throw new Error('No proGen Flow customer for this request.');
  return user.userId;
}

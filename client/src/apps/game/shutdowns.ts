/** Game shutdowns still writing their final save, keyed by game id. */
export const pendingShutdowns = new Map<string, Promise<void>>();

/** Resolves once every game that is shutting down has finished saving. */
export async function settleGameShutdowns(): Promise<void> {
  await Promise.allSettled([...pendingShutdowns.values()]);
}

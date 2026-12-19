/** One JSON line per failure that a run carries on past. */
export const logFailure = (event: string, key: string, error: unknown) =>
  console.error(
    JSON.stringify({ event, key, message: error instanceof Error ? error.message : String(error) }),
  );

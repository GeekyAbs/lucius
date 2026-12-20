import type { APIResponse } from "@forge/api";

/** The body of a Jira answer, or an error naming what was asked for. */
export async function json(res: APIResponse, what: string): Promise<unknown> {
  if (!res.ok) throw new Error(`${what}: ${res.status} ${await res.text()}`);
  return res.json();
}

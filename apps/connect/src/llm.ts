import { chat } from "@forge/llm";
import type { z } from "zod";

export type Ask = typeof chat;

export const FIRST_MODEL = "claude-haiku-5-5";
export const SECOND_MODEL = "claude-sonnet-5-5";

// FIXME(forge-llm-error-export): @forge/llm 1.1.2 does not export ForgeLlmAPIError, so match on status.
export const isQuotaError = (err: unknown) =>
  typeof err === "object" && err !== null && "status" in err && err.status === 429;

/** Undefined when it does not parse: the parser's own error quotes the text. */
export function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** One extraction call with the schema forced as a tool. Null when the model returns nothing parseable. */
export async function extract<T>(
  ask: Ask,
  input: {
    model: string;
    system: string;
    user: string;
    maxTokens: number;
    tool: { name: string; description: string; parameters: object; output: z.ZodType<T> };
  },
): Promise<T | null> {
  const { name, description, parameters, output } = input.tool;
  const response = await ask({
    model: input.model,
    max_completion_tokens: input.maxTokens,
    messages: [
      { role: "system", content: input.system },
      { role: "user", content: input.user },
    ],
    tools: [{ type: "function", function: { name, description, parameters: { ...parameters } } }],
    tool_choice: { type: "function", function: { name } },
  });
  const args: unknown = response.choices[0]?.message.tool_calls?.[0]?.function.arguments;
  const parsed = output.safeParse(typeof args === "string" ? safeJson(args) : args);
  if (parsed.success) return parsed.data;
  console.warn(
    JSON.stringify({
      model: input.model,
      tool: name,
      // Never the answer itself: it quotes the supplier.
      finish: response.choices[0]?.finish_reason,
      issues: parsed.error.issues.slice(0, 5).map(({ path, code }) => `${path.join(".")}: ${code}`),
    }),
  );
  return null;
}

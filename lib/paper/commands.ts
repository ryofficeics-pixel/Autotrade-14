import { configProblems } from "../risk/config";

/** Everything the operator can ask the worker to do. The web process only queues these; the worker executes them. */
export const COMMANDS = ["KILL", "CLOSE_ALL", "RESUME", "RESET_DRAWDOWN", "SET_CONFIG", "SKIP_GAP"] as const;
export type Command = (typeof COMMANDS)[number];

export function parseCommand(body: unknown): { ok: true; command: Command; params: Record<string, unknown> } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Body must be an object" };
  const { command, params = {}, ...rest } = body as Record<string, unknown>;
  if (Object.keys(rest).length) return { ok: false, error: `Unknown field ${Object.keys(rest)[0]}` };
  if (!COMMANDS.includes(command as Command)) return { ok: false, error: "Unknown command" };
  if (!params || typeof params !== "object" || Array.isArray(params)) return { ok: false, error: "params must be an object" };
  const input = params as Record<string, unknown>;
  const expected = command === "SET_CONFIG" ? "config" : command === "SKIP_GAP" ? "id" : null;
  if (Object.keys(input).some((key) => key !== expected)) return { ok: false, error: "Unexpected params" };
  if (command === "SKIP_GAP" && !(Number.isSafeInteger(input.id) && (input.id as number) > 0)) return { ok: false, error: "id must be a position number" };
  if (command === "SET_CONFIG") {
    const problems = configProblems(input.config);
    if (problems.length) return { ok: false, error: problems.join("; ") };
  }
  return { ok: true, command: command as Command, params: input };
}

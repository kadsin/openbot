import { join } from "node:path";

/**
 * Gives one OpenCode client process its own data home, so its SQLite session
 * database is not shared with other OpenCode clients on the same computer.
 */
export function openCodeClientDataHome(providerStateDirectory: string, scope: string): Record<string, string> {
  return { XDG_DATA_HOME: join(providerStateDirectory, "opencode-clients", scope) };
}

/**
 * The private home goes last so an inherited or agent-provided XDG_DATA_HOME
 * cannot point the client back at the shared database.
 */
export function mergeOpenCodeClientEnv(
  dataHome: Record<string, string>,
  layers: ReadonlyArray<Readonly<Record<string, string>> | undefined>,
): Record<string, string> {
  return Object.assign({}, ...layers, dataHome);
}

/**
 * Build the environment used to derive the confinement allowlist. It must
 * contain the private home, otherwise the sandbox only permits the old shared
 * folder and OpenCode cannot write its database.
 */
export function openCodeClientConfinementEnv(dataHome: Record<string, string>): NodeJS.ProcessEnv {
  return { ...process.env, ...dataHome };
}

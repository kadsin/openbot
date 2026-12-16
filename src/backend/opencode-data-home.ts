import { join } from "node:path";

/**
 * Gives one OpenCode client process its own data home, so its SQLite session
 * database is not shared with other OpenCode clients on the same computer.
 */
export function openCodeClientDataHome(providerStateDirectory: string, scope: string): Record<string, string> {
  return { XDG_DATA_HOME: join(providerStateDirectory, "opencode-clients", scope) };
}

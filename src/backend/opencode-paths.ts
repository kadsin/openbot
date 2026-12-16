import { homedir } from "node:os";
import { join } from "node:path";

/**
 * The data directory OpenCode resolves from an environment: XDG_DATA_HOME, or
 * the home's .local/share when it is not set. Kept here so path decisions can
 * be shared without pulling in the process-confinement module.
 */
export function openCodeDataDirectory(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  return join(env.XDG_DATA_HOME?.trim() || join(home, ".local/share"), "opencode");
}

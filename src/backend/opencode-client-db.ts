import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openCodeDataDirectory } from "./opencode-paths";
import type { ProviderStatePaths } from "./process-confinement";

const DEFAULT_DATABASE_FILE = "opencode.db";

/**
 * Describes the private database of one OpenCode client. Only the database is
 * relocated: every other OpenCode path (config, auth.json, cache, state) keeps
 * the location the user's environment gives it.
 */
export interface PrivateOpenCodeDatabase {
  /** Environment layer that redirects this client to its own database file. */
  readonly env: Record<string, string>;
  /** Absolute path of the private database file. */
  readonly path: string;
  /** Directory that holds the private database, for the sandbox allowlist. */
  readonly directory: string;
  /** Where the database was before the change, or null when there is no file. */
  readonly sourcePath: string | null;
}

/**
 * Point one client at its own database under provider state. The file name is
 * kept from the caller's OPENCODE_DB (defaulting to opencode.db), so a custom
 * name still behaves as expected; only the directory changes.
 */
export function privateOpenCodeDatabase(
  providerStateDirectory: string,
  scope: string,
  baseEnv: NodeJS.ProcessEnv,
  home?: string,
): PrivateOpenCodeDatabase {
  const directory = resolve(join(providerStateDirectory, "opencode-clients", scope));
  const configured = baseEnv.OPENCODE_DB?.trim();
  const fileName = configured && configured !== ":memory:" ? basename(configured) : DEFAULT_DATABASE_FILE;
  const path = resolve(directory, fileName);
  return {
    env: { OPENCODE_DB: path },
    path,
    directory,
    sourcePath: sharedDatabasePath(baseEnv, home, configured),
  };
}

/**
 * Where OpenCode kept the database before the change. Channel builds may name
 * it opencode-<channel>.db, so fall back to the newest matching file when the
 * default name is absent.
 */
function sharedDatabasePath(baseEnv: NodeJS.ProcessEnv, home: string | undefined, configured: string | undefined): string | null {
  if (configured === ":memory:") return null;
  const dataDirectory = openCodeDataDirectory(baseEnv, home);
  if (configured) return resolve(dataDirectory, configured);

  const primary = resolve(dataDirectory, DEFAULT_DATABASE_FILE);
  if (existsSync(primary)) return primary;
  let newest: { path: string; mtimeMs: number } | undefined;
  try {
    for (const entry of readdirSync(dataDirectory, { withFileTypes: true })) {
      if (!entry.isFile() || !/^opencode-.+\.db$/.test(entry.name)) continue;
      const path = resolve(dataDirectory, entry.name);
      const mtimeMs = statSync(path).mtimeMs;
      if (!newest || mtimeMs > newest.mtimeMs) newest = { path, mtimeMs };
    }
  } catch {
    return primary;
  }
  return newest?.path ?? primary;
}

/**
 * The private database goes last so no other environment layer can point the
 * client back at the shared database. All other variables keep their usual
 * precedence.
 */
export function mergeOpenCodeClientDbEnv(
  database: PrivateOpenCodeDatabase,
  layers: ReadonlyArray<Readonly<Record<string, string>> | undefined>,
): Record<string, string> {
  return Object.assign({}, ...layers, database.env);
}

/**
 * The sandbox must allow the new database directory as well as the paths it
 * already allowed. Everything except the database stays where it was.
 */
export function openCodeClientConfinementPaths(
  database: PrivateOpenCodeDatabase,
  basePaths: ProviderStatePaths,
): ProviderStatePaths {
  return { ...basePaths, writable: [...basePaths.writable, database.directory] };
}

/**
 * Copy the existing database into the private file before OpenCode first opens
 * it, so sessions and stored credentials are not lost. VACUUM INTO takes a
 * consistent snapshot that includes WAL content and never writes to the
 * source. An existing destination is left untouched, which also makes this
 * safe to call on every launch.
 */
export function copyOpenCodeDatabase(database: PrivateOpenCodeDatabase): "copied" | "unchanged" {
  if (!database.sourcePath || !existsSync(database.sourcePath)) return "unchanged";
  if (existsSync(database.path)) return "unchanged";
  mkdirSync(database.directory, { recursive: true, mode: 0o700 });
  const source = new DatabaseSync(database.sourcePath, { readOnly: true });
  try {
    source.exec("PRAGMA busy_timeout = 5000");
    const quoted = database.path.replace(/'/g, "''");
    source.exec(`VACUUM INTO '${quoted}'`);
  } finally {
    source.close();
  }
  return "copied";
}

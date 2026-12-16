import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "bun:test";
import {
  copyOpenCodeDatabase,
  mergeOpenCodeClientDbEnv,
  openCodeClientConfinementPaths,
  privateOpenCodeDatabase,
} from "./opencode-client-db";
import type { ProviderStatePaths } from "./process-confinement";

const tempRoots: string[] = [];

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "opencode-client-db-test-"));
  tempRoots.push(root);
  return root;
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("privateOpenCodeDatabase", () => {
  it("gives two clients separate database files under provider state", () => {
    const state = join(tempRoot(), "state");
    const first = privateOpenCodeDatabase(state, "opencode-1", {});
    const second = privateOpenCodeDatabase(state, "opencode-2", {});

    expect(first.path).toBe(resolve(state, "opencode-clients", "opencode-1", "opencode.db"));
    expect(second.path).toBe(resolve(state, "opencode-clients", "opencode-2", "opencode.db"));
    expect(first.path).not.toBe(second.path);
    expect(first.env).toEqual({ OPENCODE_DB: first.path });
  });

  it("finds the old database in the user's XDG data home", () => {
    const root = tempRoot();
    const xdg = join(root, "xdg-data");
    const database = privateOpenCodeDatabase(join(root, "state"), "opencode-1", { XDG_DATA_HOME: xdg }, join(root, "home"));

    expect(database.sourcePath).toBe(resolve(xdg, "opencode", "opencode.db"));
  });

  it("finds a channel-suffixed database when the default name is absent", () => {
    const root = tempRoot();
    const xdg = join(root, "xdg-data");
    const dataDirectory = join(xdg, "opencode");
    mkdirSync(dataDirectory, { recursive: true });
    const channelDatabase = join(dataDirectory, "opencode-beta.db");
    writeFileSync(channelDatabase, "snapshot");

    const database = privateOpenCodeDatabase(join(root, "state"), "opencode-1", { XDG_DATA_HOME: xdg }, join(root, "home"));

    expect(database.sourcePath).toBe(channelDatabase);
  });

  it("keeps a custom database file name while changing only its directory", () => {
    const root = tempRoot();
    const state = join(root, "state");
    const xdg = join(root, "xdg-data");
    const database = privateOpenCodeDatabase(state, "opencode-1", { XDG_DATA_HOME: xdg, OPENCODE_DB: "custom.db" }, join(root, "home"));

    expect(database.path).toBe(resolve(state, "opencode-clients", "opencode-1", "custom.db"));
    expect(database.sourcePath).toBe(resolve(xdg, "opencode", "custom.db"));
  });

  it("reads an absolute OPENCODE_DB source as given", () => {
    const root = tempRoot();
    const absolute = resolve(root, "elsewhere", "custom.db");
    const database = privateOpenCodeDatabase(join(root, "state"), "opencode-1", { OPENCODE_DB: absolute }, join(root, "home"));

    expect(database.sourcePath).toBe(absolute);
    expect(database.path).toBe(resolve(join(root, "state"), "opencode-clients", "opencode-1", "custom.db"));
  });

  it("has no source to copy when OPENCODE_DB is :memory:", () => {
    const root = tempRoot();
    const database = privateOpenCodeDatabase(join(root, "state"), "opencode-1", { OPENCODE_DB: ":memory:" }, join(root, "home"));

    expect(database.sourcePath).toBeNull();
    expect(database.path).toBe(resolve(join(root, "state"), "opencode-clients", "opencode-1", "opencode.db"));
  });
});

describe("mergeOpenCodeClientDbEnv", () => {
  it("keeps the private database even when a later layer sets OPENCODE_DB", () => {
    const root = tempRoot();
    const database = privateOpenCodeDatabase(join(root, "state"), "opencode-1", {});
    const merged = mergeOpenCodeClientDbEnv(database, [
      { OPENCODE_DB: "/shared/opencode.db", OPENCODE_API_KEY: "k" },
      { XDG_DATA_HOME: "/shared/home" },
    ]);

    expect(merged.OPENCODE_DB).toBe(database.path);
    expect(merged.OPENCODE_API_KEY).toBe("k");
    expect(merged.XDG_DATA_HOME).toBe("/shared/home");
  });
});

describe("openCodeClientConfinementPaths", () => {
  it("adds the private database directory without changing other allowlist paths", () => {
    const root = tempRoot();
    const xdg = join(root, "xdg-data");
    const home = join(root, "home");
    const env = { XDG_DATA_HOME: xdg };
    const database = privateOpenCodeDatabase(join(root, "state"), "opencode-1", env, home);
    const baseline: ProviderStatePaths = {
      writable: [join(xdg, "opencode"), join(home, ".local/state/opencode"), "/tmp/openbot-confined-cache"],
      protected: [],
    };
    const paths = openCodeClientConfinementPaths(database, baseline);

    expect(paths.writable).toEqual([...baseline.writable, database.directory]);
    expect(paths.protected).toEqual(baseline.protected);
  });
});

describe("copyOpenCodeDatabase", () => {
  it("copies the old database, including WAL content, without changing the source", () => {
    const root = tempRoot();
    const xdg = join(root, "xdg-data");
    const env = { XDG_DATA_HOME: xdg };
    const database = privateOpenCodeDatabase(join(root, "state"), "opencode-1", env, join(root, "home"));
    const source = database.sourcePath!;
    mkdirSync(dirname(source), { recursive: true });

    const old = new DatabaseSync(source);
    old.exec("CREATE TABLE session (id TEXT PRIMARY KEY, data TEXT)");
    old.prepare("INSERT INTO session VALUES (?, ?)").run("abc", "hello");
    old.exec("PRAGMA journal_mode = WAL");
    old.prepare("INSERT INTO session VALUES (?, ?)").run("def", "wal-data");
    old.close();

    expect(copyOpenCodeDatabase(database)).toBe("copied");

    const copied = new DatabaseSync(database.path, { readOnly: true });
    expect(copied.prepare("SELECT * FROM session ORDER BY id").all()).toEqual([
      { id: "abc", data: "hello" },
      { id: "def", data: "wal-data" },
    ]);
    copied.close();

    expect(existsSync(source)).toBe(true);
    const unchangedSource = new DatabaseSync(source, { readOnly: true });
    expect(unchangedSource.prepare("SELECT COUNT(*) AS count FROM session").get()).toEqual({ count: 2 });
    unchangedSource.close();
  });

  it("does not overwrite a database that already exists", () => {
    const root = tempRoot();
    const xdg = join(root, "xdg-data");
    const env = { XDG_DATA_HOME: xdg };
    const database = privateOpenCodeDatabase(join(root, "state"), "opencode-1", env, join(root, "home"));
    const source = database.sourcePath!;
    mkdirSync(dirname(source), { recursive: true });

    const old = new DatabaseSync(source);
    old.exec("CREATE TABLE marker (value TEXT)");
    old.prepare("INSERT INTO marker VALUES (?)").run("old");
    old.close();

    mkdirSync(database.directory, { recursive: true });
    const existing = new DatabaseSync(database.path);
    existing.exec("CREATE TABLE marker (value TEXT)");
    existing.prepare("INSERT INTO marker VALUES (?)").run("mine");
    existing.close();

    expect(copyOpenCodeDatabase(database)).toBe("unchanged");

    const kept = new DatabaseSync(database.path, { readOnly: true });
    expect(kept.prepare("SELECT value FROM marker").all()).toEqual([{ value: "mine" }]);
    kept.close();
  });

  it("does nothing when there is no old database to copy", () => {
    const root = tempRoot();
    const database = privateOpenCodeDatabase(join(root, "state"), "opencode-9", {}, join(root, "home"));

    expect(copyOpenCodeDatabase(database)).toBe("unchanged");
    expect(existsSync(database.path)).toBe(false);
  });
});

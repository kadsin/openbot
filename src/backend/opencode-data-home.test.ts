import { join } from "node:path";
import { describe, expect, it } from "bun:test";
import { mergeOpenCodeClientEnv, openCodeClientConfinementEnv, openCodeClientDataHome } from "./opencode-data-home";

const STATE = "/state/OpenBot";

describe("openCodeClientDataHome", () => {
  it("gives two OpenCode clients separate data homes under provider state", () => {
    const first = openCodeClientDataHome(STATE, "client-1");
    const second = openCodeClientDataHome(STATE, "client-2");

    expect(first).toEqual({ XDG_DATA_HOME: join(STATE, "opencode-clients", "client-1") });
    expect(second).toEqual({ XDG_DATA_HOME: join(STATE, "opencode-clients", "client-2") });
  });

  it("keeps the private home when a later environment layer sets XDG_DATA_HOME", () => {
    const dataHome = openCodeClientDataHome(STATE, "client-1");
    const merged = mergeOpenCodeClientEnv(dataHome, [{ XDG_DATA_HOME: "/shared/home" }, { OPENCODE_API_KEY: "k" }]);

    expect(merged.XDG_DATA_HOME).toBe(join(STATE, "opencode-clients", "client-1"));
    expect(merged.OPENCODE_API_KEY).toBe("k");
  });

  it("gives confinement the same private home the client writes to", () => {
    const dataHome = openCodeClientDataHome(STATE, "client-1");
    const env = openCodeClientConfinementEnv(dataHome);

    expect(env.XDG_DATA_HOME).toBe(join(STATE, "opencode-clients", "client-1"));
  });
});

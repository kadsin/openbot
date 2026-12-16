import { describe, expect, it } from "bun:test";
import { openCodeClientDataHome } from "./opencode-data-home";

describe("openCodeClientDataHome", () => {
  it("gives two OpenCode clients separate data homes under provider state", () => {
    const first = openCodeClientDataHome("/state/OpenBot", "client-1");
    const second = openCodeClientDataHome("/state/OpenBot", "client-2");

    expect(first).toEqual({ XDG_DATA_HOME: "/state/OpenBot/opencode-clients/client-1" });
    expect(second).toEqual({ XDG_DATA_HOME: "/state/OpenBot/opencode-clients/client-2" });
  });
});

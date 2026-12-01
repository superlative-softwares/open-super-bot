// @vitest-environment node

import { describe, expect, it } from "vitest";
import { parseDevelopmentTarget } from "./dev-services";

describe("dev start options", () => {
  it("opens a new profile empty unless --seed is passed", () => {
    expect(parseDevelopmentTarget(["app"]).seed).toBe(false);
    expect(parseDevelopmentTarget(["app", "--seed"]).seed).toBe(true);
  });
});

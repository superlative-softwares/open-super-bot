// @vitest-environment node

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { developmentStatePaths, resetDevelopmentState } from "./reset-dev-state";

const checkout = `wt-${"a".repeat(64)}`;
const otherCheckout = `wt-${"b".repeat(64)}`;
const roots: string[] = [];

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "openbot-reset-"));
  roots.push(root);
  return root;
}

function profile(root: string, name: string): string {
  const path = join(root, name);
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, "openbot.db"), "");
  return path;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("dev reset", () => {
  it("lists this checkout's app and test-client profiles before the shared ones", () => {
    const root = tempRoot();
    expect(developmentStatePaths(root, checkout)).toEqual(
      [
        `OpenBot Dev ${checkout}`,
        `OpenBot Dev Test Client ${checkout}`,
        "OpenBot Dev",
        "OpenBot Dev Test Client",
        "OpenBot Dev Host",
      ].map((name) => join(root, name)),
    );
  });

  it("lists only the shared profiles without a checkout", () => {
    const root = tempRoot();
    expect(developmentStatePaths(root)).toEqual(
      ["OpenBot Dev", "OpenBot Dev Test Client", "OpenBot Dev Host"].map((name) => join(root, name)),
    );
  });

  it("deletes this checkout's profile and keeps another checkout's", async () => {
    const root = tempRoot();
    const home = tempRoot();
    const own = profile(root, `OpenBot Dev ${checkout}`);
    const shared = profile(root, "OpenBot Dev");
    const other = profile(root, `OpenBot Dev ${otherCheckout}`);

    const deleted = await resetDevelopmentState(root, home, () => {}, checkout);

    expect(deleted).toEqual([own, shared]);
    expect(existsSync(own)).toBe(false);
    expect(existsSync(shared)).toBe(false);
    expect(existsSync(other)).toBe(true);
  });
});

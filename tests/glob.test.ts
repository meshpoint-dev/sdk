import { describe, expect, it } from "vitest";
import { globToRegExp, matchesGlob } from "../src/glob.js";

describe("check globs", () => {
  it("matches the way .gitignore readers expect", () => {
    expect(matchesGlob("*.sh", "scripts/run.sh")).toBe(true);
    expect(matchesGlob("*.sh", "run.sh")).toBe(true);
    expect(matchesGlob("*.sh", "scripts/run.shx")).toBe(false);
    expect(matchesGlob("src/*.ts", "src/a.ts")).toBe(true);
    expect(matchesGlob("src/*.ts", "src/deep/a.ts")).toBe(false);
    expect(matchesGlob("src/**/*.ts", "src/deep/er/a.ts")).toBe(true);
    expect(matchesGlob("src/**/*.ts", "src/a.ts")).toBe(true);
    expect(matchesGlob("**/*.{ts,tsx}", "web/x.tsx")).toBe(true);
    expect(matchesGlob("**/*.{ts,tsx}", "web/x.js")).toBe(false);
    expect(matchesGlob("scripts/**", "scripts/a/b.sh")).toBe(true);
    expect(matchesGlob("scripts/**", "script/x.sh")).toBe(false);
    expect(matchesGlob("src/?.ts", "src/a.ts")).toBe(true);
    expect(matchesGlob("src/a.ts", "src/a+ts")).toBe(false);
    expect(globToRegExp("a.{b").test("a.{b")).toBe(true);
  });
});

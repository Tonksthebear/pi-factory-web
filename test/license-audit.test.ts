import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function isMitLicense(license: unknown): boolean {
  if (typeof license !== "string") return false;
  const normalized = license.trim();
  return normalized === "MIT" || /\bMIT\b/.test(normalized) && /\bOR\b/.test(normalized);
}

describe("strict MIT license policy", () => {
  it("verifies every direct dependency in package.json is MIT licensed", () => {
    const pkgPath = resolve(process.cwd(), "package.json");
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
      license?: string;
      dependencies?: Record<string, string>;
    };
    expect(pkg.license).toBe("MIT");
    for (const dep of Object.keys(pkg.dependencies ?? {})) {
      const depPkgPath = resolve(process.cwd(), "node_modules", dep, "package.json");
      const depPkg = JSON.parse(readFileSync(depPkgPath, "utf8")) as { license?: string };
      expect(isMitLicense(depPkg.license), `${dep} has non-MIT license: ${String(depPkg.license)}`).toBe(true);
    }
  });
});

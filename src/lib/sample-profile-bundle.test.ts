/**
 * Regression guard for report item #17: the ~9.1 MB sample profile must
 * never ship in the initial JavaScript bundle again.
 *
 * Today `src/lib/sample-profile.ts` (~9.2 MB) is NOT bundled at all: app
 * code loads the demo profile on demand with `fetch("/sample-profile.json")`
 * inside a user-triggered handler only (login, settings, dev hatch,
 * developer dashboard), the JSON is generated at build time by
 * `scripts/generate-sample-data.ts`, and the service-worker precache covers
 * `assets/*` only. Verified against a production build on main 725329f:
 * no output chunk contains `buildSampleProfile` or any profile content,
 * and the precache manifest lists no sample JSON.
 *
 * This test locks that in. The profile module may only be imported by the
 * build-time generator and by tests — never by app code, statically or via
 * dynamic `import()`. If a future change needs the demo data in app code,
 * it must go through the on-demand `fetch("/sample-profile.json")` path.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PROJECT_ROOT = resolve(
  fileURLToPath(new URL("../..", import.meta.url)),
);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === "node_modules") continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

// Static `from "...sample-profile"` and dynamic `import("...sample-profile")`.
const SAMPLE_PROFILE_IMPORT =
  /(?:from\s+["'][^"']*sample-profile["']|import\s*\(\s*["'][^"']*sample-profile["']\s*\))/;

describe("sample profile stays out of the client bundle (item #17)", () => {
  it("no app source file imports the sample-profile module", () => {
    const offenders: string[] = [];
    for (const file of walk(join(PROJECT_ROOT, "src"))) {
      if (file.endsWith(".test.ts") || file.endsWith(".test.tsx")) continue;
      const source = readFileSync(file, "utf8");
      if (SAMPLE_PROFILE_IMPORT.test(source)) {
        offenders.push(relative(PROJECT_ROOT, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("only the build-time generator imports it outside src/", () => {
    const offenders: string[] = [];
    for (const file of walk(join(PROJECT_ROOT, "scripts"))) {
      const source = readFileSync(file, "utf8");
      if (
        SAMPLE_PROFILE_IMPORT.test(source) &&
        relative(PROJECT_ROOT, file) !==
          join("scripts", "generate-sample-data.ts")
      ) {
        offenders.push(relative(PROJECT_ROOT, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the demo-load sites fetch the pre-generated JSON on demand", () => {
    const demoLoadSites = [
      "src/routes/login.tsx",
      "src/routes/_authenticated/settings.tsx",
      "src/components/landing-developer-hatch.tsx",
      "src/components/developer-dashboard.tsx",
    ];
    for (const site of demoLoadSites) {
      const source = readFileSync(join(PROJECT_ROOT, site), "utf8");
      expect(source).toContain('fetch("/sample-profile.json")');
      expect(source).not.toMatch(SAMPLE_PROFILE_IMPORT);
    }
  });
});

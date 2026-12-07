import { describe, expect, it } from "vitest";
// The stamp script's side effect (writing tauri.properties) only runs
// when it is the main module; importing it here just exposes the pure
// version computation.
import { computeAndroidVersion } from "../../scripts/stamp-android-version.mjs";

describe("computeAndroidVersion", () => {
  it("stamps 5.2.4 as versionCode 50204", () => {
    expect(computeAndroidVersion("5.2.4")).toEqual({
      versionCode: 50204,
      versionName: "5.2.4",
    });
  });

  it("grows monotonically across releases", () => {
    expect(computeAndroidVersion("5.2.3").versionCode).toBeLessThan(
      computeAndroidVersion("5.2.4").versionCode,
    );
    expect(computeAndroidVersion("5.2.4").versionCode).toBeLessThan(
      computeAndroidVersion("5.3.0").versionCode,
    );
    expect(computeAndroidVersion("5.3.0").versionCode).toBeLessThan(
      computeAndroidVersion("6.0.0").versionCode,
    );
  });

  it("strips prerelease/build suffixes from the version name", () => {
    expect(computeAndroidVersion("5.2.4-beta.1").versionName).toBe("5.2.4");
  });

  it("fails loudly instead of stamping a bad version", () => {
    expect(() => computeAndroidVersion("not-a-version")).toThrow(/semver/);
    expect(() => computeAndroidVersion("100.0.0")).toThrow(/under 100/);
  });
});

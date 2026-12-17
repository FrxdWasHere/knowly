import { describe, expect, it } from "vitest";
import { readRightRailPreference } from "./right-rail";

describe("readRightRailPreference", () => {
  it("defaults to hidden when nothing is stored", () => {
    expect(readRightRailPreference({ getItem: () => null }, "k")).toBe(false);
    expect(readRightRailPreference(null, "k")).toBe(false);
    expect(readRightRailPreference(undefined, "k")).toBe(false);
  });

  it("is open only when the stored value is exactly open", () => {
    expect(readRightRailPreference({ getItem: () => "open" }, "k")).toBe(true);
    expect(readRightRailPreference({ getItem: () => "closed" }, "k")).toBe(false);
  });

  it("defaults to hidden when acquiring storage itself throws", () => {
    expect(
      readRightRailPreference(() => {
        throw new Error("SecurityError");
      }, "k"),
    ).toBe(false);
    expect(readRightRailPreference(() => ({ getItem: () => "open" }), "k")).toBe(true);
  });

  it("defaults to hidden when storage throws", () => {
    expect(
      readRightRailPreference(
        {
          getItem: () => {
            throw new Error("denied");
          },
        },
        "k",
      ),
    ).toBe(false);
  });
});

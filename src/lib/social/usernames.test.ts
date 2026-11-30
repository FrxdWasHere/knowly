import { describe, expect, it } from "vitest";
import { isValidUsername, normalizeUsername, validateUsername } from "./usernames";

describe("normalizeUsername", () => {
  it("lowercases and trims", () => {
    expect(normalizeUsername("  Fred_10 ")).toBe("fred_10");
  });

  it("strips a leading @", () => {
    expect(normalizeUsername("@jade")).toBe("jade");
  });

  it("turns spaces and hyphens into underscores", () => {
    expect(normalizeUsername("Fred De-Guzman")).toBe("fred_de_guzman");
  });

  it("drops characters that can never be in a handle", () => {
    expect(normalizeUsername("fr.ed!")).toBe("fred");
  });
});

describe("validateUsername", () => {
  it("accepts a clean handle", () => {
    expect(validateUsername("fred_10")).toEqual({ ok: true, normalized: "fred_10" });
  });

  it("accepts a handle after normalisation", () => {
    expect(validateUsername("@Fred")).toEqual({ ok: true, normalized: "fred" });
  });

  it("rejects an empty handle", () => {
    expect(validateUsername("   ").ok).toBe(false);
  });

  it("rejects handles shorter than 3 chars", () => {
    expect(validateUsername("ab")).toEqual({
      ok: false,
      error: "Usernames are at least 3 characters.",
    });
  });

  it("rejects handles longer than 20 chars", () => {
    expect(validateUsername("a".repeat(21)).ok).toBe(false);
  });

  it("rejects a handle starting with a digit", () => {
    expect(validateUsername("10fred").ok).toBe(false);
  });

  it("rejects a handle starting with an underscore", () => {
    expect(validateUsername("_fred").ok).toBe(false);
  });
});

describe("isValidUsername", () => {
  it("matches the DB check constraint exactly", () => {
    expect(isValidUsername("fred_10")).toBe(true);
    expect(isValidUsername("Fred")).toBe(false); // uppercase never reaches the DB
    expect(isValidUsername("ab")).toBe(false);
    expect(isValidUsername("a".repeat(21))).toBe(false);
    expect(isValidUsername("1fred")).toBe(false);
  });
});

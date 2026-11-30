import { describe, expect, it } from "vitest";
import {
  formatInviteCode,
  generateInviteCode,
  isValidInviteCode,
  normalizeInviteCode,
  validateInviteCode,
  INVITE_CODE_ALPHABET,
} from "./invite-codes";

describe("generateInviteCode", () => {
  it("produces 6 chars from the unambiguous alphabet only", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateInviteCode();
      expect(code).toHaveLength(6);
      for (const ch of code) expect(INVITE_CODE_ALPHABET).toContain(ch);
      expect(code).not.toMatch(/[01IL]/);
    }
  });

  it("is not deterministic", () => {
    const codes = new Set(Array.from({ length: 50 }, () => generateInviteCode()));
    expect(codes.size).toBeGreaterThan(40);
  });
});

describe("normalizeInviteCode", () => {
  it("uppercases, trims and strips separators", () => {
    expect(normalizeInviteCode("  abc-def ")).toBe("ABCDEF");
    expect(normalizeInviteCode("ab cd ef")).toBe("ABCDEF");
  });
});

describe("formatInviteCode", () => {
  it("groups as XXX-XXX", () => {
    expect(formatInviteCode("abcdef")).toBe("ABC-DEF");
  });

  it("leaves a wrong-length code ungrouped", () => {
    expect(formatInviteCode("abc")).toBe("ABC");
  });
});

describe("validateInviteCode", () => {
  it("accepts a clean code, including grouped input", () => {
    expect(validateInviteCode("ABC-DEF")).toEqual({ ok: true, normalized: "ABCDEF" });
    expect(validateInviteCode("k7m2pq")).toEqual({ ok: true, normalized: "K7M2PQ" });
  });

  it("rejects an empty code", () => {
    expect(validateInviteCode("").ok).toBe(false);
  });

  it("rejects the wrong length", () => {
    expect(validateInviteCode("ABCDE").ok).toBe(false);
    expect(validateInviteCode("ABCDEFG").ok).toBe(false);
  });

  it("rejects look-alike characters with a helpful message", () => {
    for (const bad of ["ABCDE0", "ABCDE1", "ABCDEI", "ABCDEL"]) {
      const result = validateInviteCode(bad);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/0, 1, I or L/);
    }
  });

  it("rejects other invalid characters", () => {
    expect(validateInviteCode("ABCDE!").ok).toBe(false);
  });
});

describe("isValidInviteCode", () => {
  it("matches the DB check constraint exactly", () => {
    expect(isValidInviteCode("ABCDEF")).toBe(true);
    expect(isValidInviteCode("234567")).toBe(true);
    expect(isValidInviteCode("ABCDE0")).toBe(false);
    expect(isValidInviteCode("abcdef")).toBe(false);
    expect(isValidInviteCode("ABCDE")).toBe(false);
  });
});

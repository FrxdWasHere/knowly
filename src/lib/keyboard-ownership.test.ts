import { describe, expect, it } from "vitest";
import { isInsideDialog } from "./keyboard-ownership";

/**
 * Minimal element stand-in: `closest` answers from the ancestor roles
 * the fake element sits under, matching the selector contract the
 * helper relies on (node test environment has no DOM).
 */
function elementUnderRoles(roles: string[]): EventTarget {
  return {
    closest: (selector: string) =>
      roles.some((role) => selector.includes(`[role="${role}"]`)) ? {} : null,
  } as unknown as EventTarget;
}

describe("isInsideDialog", () => {
  it("is true for the command palette Close button inside its dialog", () => {
    expect(isInsideDialog(elementUnderRoles(["dialog"]))).toBe(true);
  });

  it("is true inside an alert dialog", () => {
    expect(isInsideDialog(elementUnderRoles(["alertdialog"]))).toBe(true);
  });

  it("is false for page controls outside any dialog", () => {
    expect(isInsideDialog(elementUnderRoles([]))).toBe(false);
    expect(isInsideDialog(elementUnderRoles(["button", "main"]))).toBe(false);
  });

  it("is false for null and non-element targets", () => {
    expect(isInsideDialog(null)).toBe(false);
    expect(isInsideDialog({} as EventTarget)).toBe(false);
  });
});

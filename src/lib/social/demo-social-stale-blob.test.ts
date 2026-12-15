/**
 * Regression (15 Dec 2026): a stale demo blob missing newer
 * collections must read as empty lists, never crash the Friends
 * page on `.filter` of undefined.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  demoListBlocked,
  demoListFriends,
  demoListIncomingRequests,
  demoListOutgoingRequests,
  getDemoSocial,
} from "./demo-social";

describe("stale demo blob", () => {
  beforeEach(() => {
    const values = new Map<string, string>();
    values.set(
      "knowly.demo-social.v1",
      JSON.stringify({ version: 1, me: { id: "demo-me", display_name: "Alex" } }),
    );
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => values.get(k) ?? null,
        setItem: (k: string, v: string) => values.set(k, v),
        removeItem: (k: string) => values.delete(k),
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("normalizes missing collections to empty arrays", () => {
    const data = getDemoSocial();
    expect(data?.friendships).toEqual([]);
    expect(data?.profiles).toEqual([]);
    expect(data?.inviteCodes).toEqual({});
  });

  it("friends lists resolve empty instead of throwing", () => {
    expect(demoListFriends()).toEqual({ ok: true, data: [] });
    expect(demoListIncomingRequests()).toEqual({ ok: true, data: [] });
    expect(demoListOutgoingRequests()).toEqual({ ok: true, data: [] });
    expect(demoListBlocked()).toEqual({ ok: true, data: [] });
  });
});

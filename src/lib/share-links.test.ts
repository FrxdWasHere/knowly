import { describe, expect, it, vi } from "vitest";
import {
  isValidCustomShareSlug,
  isValidShareIdentifier,
  normalizeCustomShareSlug,
} from "./share-links";

describe("custom share URLs", () => {
  it("normalizes custom slugs and accepts URL-safe slug formats", () => {
    expect(normalizeCustomShareSlug("  Biology-Review  ")).toBe("biology-review");
    expect(isValidCustomShareSlug("biology-review")).toBe(true);
    expect(isValidCustomShareSlug("bio2")).toBe(true);
    expect(isValidCustomShareSlug("ab")).toBe(false);
    expect(isValidCustomShareSlug("-biology")).toBe(false);
    expect(isValidCustomShareSlug("biology-")).toBe(false);
    expect(isValidCustomShareSlug("biology review")).toBe(false);
    expect(isValidCustomShareSlug("a".repeat(41))).toBe(false);
  });

  it("continues accepting opaque tokens and only accepts short aliases as identifiers", () => {
    expect(isValidShareIdentifier("a".repeat(43))).toBe(true);
    expect(isValidShareIdentifier("biology-review")).toBe(true);
    expect(isValidShareIdentifier("a".repeat(42))).toBe(false);
  });
});

/**
 * readSharedResource (report item #90): the unconfigured case must come
 * back as a typed "unavailable" result instead of throwing on the lazy
 * Supabase Proxy, so the share page can say sharing isn't set up.
 */
const shareMocks = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: null as any,
}));

vi.mock("@/lib/social/social-client", () => ({
  getSocialClient: () => shareMocks.client,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {},
}));

import { readSharedResource } from "./share-links";

const validPayload = { version: 1, resourceType: "deck", title: "Biology" };

function rpcResolves(data: unknown, error: unknown = null) {
  shareMocks.client = { rpc: vi.fn(async () => ({ data, error })) };
}

describe("readSharedResource — unconfigured build (item #90)", () => {
  it("returns unavailable/unconfigured without touching Supabase", async () => {
    shareMocks.client = null;
    const result = await readSharedResource("abc");
    expect(result).toEqual({ status: "unavailable", reason: "unconfigured" });
  });
});

describe("readSharedResource — configured build (item #90)", () => {
  it("returns the resource when the RPC succeeds", async () => {
    rpcResolves({ title: "Biology", resourceType: "deck", payload: validPayload });
    const result = await readSharedResource("abc");
    expect(result.status).toBe("ready");
    if (result.status === "ready") {
      expect(result.resource.title).toBe("Biology");
      expect(result.resource.resourceType).toBe("deck");
    }
    expect(shareMocks.client.rpc).toHaveBeenCalledWith("read_shared_resource", {
      p_token: "abc",
    });
  });

  it("returns not-found when the link has no row", async () => {
    rpcResolves(null);
    const result = await readSharedResource("abc");
    expect(result).toEqual({ status: "unavailable", reason: "not-found" });
  });

  it("returns not-found when the payload does not parse as a snapshot", async () => {
    rpcResolves({ title: "Biology", resourceType: "deck", payload: { nope: true } });
    const result = await readSharedResource("abc");
    expect(result).toEqual({ status: "unavailable", reason: "not-found" });
  });

  it("returns an error result instead of throwing when the RPC errors", async () => {
    rpcResolves(null, { message: "boom" });
    const result = await readSharedResource("abc");
    expect(result).toEqual({ status: "error", message: "boom" });
  });

  it("returns an error result instead of throwing when the RPC rejects", async () => {
    shareMocks.client = {
      rpc: vi.fn(async () => {
        throw new Error("network down");
      }),
    };
    const result = await readSharedResource("abc");
    expect(result).toEqual({ status: "error", message: "network down" });
  });
});

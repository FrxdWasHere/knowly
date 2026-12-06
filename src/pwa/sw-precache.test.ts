/**
 * Service-worker precache tests (#113).
 *
 * public/sw.js runs in a worker, not in vitest — so this test executes
 * the real file in a `node:vm` sandbox with faked `self` / `caches` /
 * `fetch`, fires the install handler, and asserts on the outcome:
 * one bad asset must no longer kill offline entirely, while a bad
 * CORE asset still fails the install.
 */
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const SW_SOURCE = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");

type FakeResponse = {
  ok: boolean;
  status: number;
  headers: { get: (name: string) => string | null };
  json?: () => Promise<unknown>;
};

function okResponse(extra: Partial<FakeResponse> = {}): FakeResponse {
  return {
    ok: true,
    status: 200,
    headers: { get: () => "" },
    ...extra,
  };
}

function runInstall(assetStatus: Record<string, number>): {
  installPromise: Promise<void>;
  stored: Map<string, string>;
} {
  const listeners = new Map<string, (event: { waitUntil: (p: Promise<void>) => void }) => void>();
  const stored = new Map<string, string>();
  const cache = {
    put: async (key: string, _response: FakeResponse) => {
      stored.set(key, "cached");
    },
    match: async () => undefined,
  };
  const fetchImpl = async (url: string): Promise<FakeResponse> => {
    // Look statuses up by path (the manifest URL carries a ?v= query).
    const path = url.split("?")[0];
    const status = assetStatus[path] ?? assetStatus[url] ?? 200;
    if (status !== 200) return { ok: false, status, headers: { get: () => null } };
    if (path === "/knowly-precache.json") {
      return okResponse({
        json: async () => ({
          assets: ["/assets/app.js", "/assets/bad.js", "/assets/other.css"],
        }),
      });
    }
    return okResponse();
  };

  const sandbox: Record<string, unknown> = {
    console,
    URL,
    Set,
    Promise,
    caches: { open: async () => cache, keys: async () => [] },
    fetch: fetchImpl,
    self: {
      location: { href: "https://example.com/sw.js?v=1.0.0" },
      addEventListener: (
        type: string,
        fn: (event: { waitUntil: (p: Promise<void>) => void }) => void,
      ) => {
        listeners.set(type, fn);
      },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
  };
  runInNewContext(SW_SOURCE, sandbox);

  let installPromise: Promise<void> = Promise.resolve();
  const install = listeners.get("install");
  if (!install) throw new Error("sw.js registered no install handler");
  install({ waitUntil: (p) => void (installPromise = p) });
  return { installPromise, stored };
}

describe("sw.js precache (#113)", () => {
  it("installs with one bad non-core asset — good assets still cached", async () => {
    const { installPromise, stored } = runInstall({ "/assets/bad.js": 404 });

    await expect(installPromise).resolves.toBeUndefined();
    expect(stored.get("/assets/app.js")).toBe("cached");
    expect(stored.get("/assets/other.css")).toBe("cached");
    expect(stored.has("/assets/bad.js")).toBe(false);
    expect(stored.get("/manifest.webmanifest")).toBe("cached");
  });

  it("fails the install when a CORE asset is bad", async () => {
    const { installPromise } = runInstall({ "/favicon.png": 404 });

    await expect(installPromise).rejects.toThrow(/favicon\.png/);
  });

  it("fails the install when the precache manifest cannot load", async () => {
    const { installPromise } = runInstall({ "/knowly-precache.json": 404 });

    await expect(installPromise).rejects.toThrow(/offline asset list/);
  });
});

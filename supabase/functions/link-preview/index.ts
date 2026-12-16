/**
 * Link-preview edge function (chat features, theme C — item 19).
 *
 * POST { url } -> { url, title, description, image_url, site_name }
 *
 * Client-side Open Graph fetching is blocked by CORS, so this function
 * fetches the page server-side, parses its og:/twitter: meta tags and
 * returns a clean preview. Results are cached for 7 days in the
 * `link_previews` table (migration section C) so a link shared twice
 * is fetched once; when the table is missing (migration not run) the
 * function still works — it just fetches every time.
 *
 * Deploy (Fred — run once from the repo root; needs the Supabase CLI
 * logged in, `supabase login`, and the project linked,
 * `supabase link --project-ref hcwinzizfrgjbbuxzitj`):
 *   1. supabase functions deploy link-preview
 *   2. supabase secrets set SUPABASE_URL=<project url> SUPABASE_SERVICE_ROLE_KEY=<service_role key>
 *      (the service key is in the Supabase dashboard: Settings -> API.
 *      The function reads the cache table with it; without the secrets
 *      it still fetches live, just without caching.)
 *   3. Run migration section C so the `link_previews` table exists.
 * Until it is deployed, `fetchLinkPreview` returns "unavailable" and
 * chat shows the plain link — nothing breaks.
 *
 * Safety (SEC-04/SEC-16): only http(s) URLs; localhost / private /
 * link-local / CGNAT / ULA hosts are refused on the initial URL AND on
 * every redirect hop (redirects are followed manually, max 3);
 * hostnames are DNS-resolved and refused if any answer is private
 * (rebinding defence where the runtime exposes resolveDns); userinfo
 * and fragments are stripped before fetch/cache; the caller must
 * present a real user JWT (the public anon key is not enough) and is
 * rate-limited per user; 5 s timeout covering the body read; 2 MB cap
 * with reader cancellation; the page is never executed, only its meta
 * tags are read.
 */
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

// CORS is restricted to the app's own origins (SEC-04); unknown
// origins get no ACAO header and the browser blocks the read. The
// Tauri webview origin is included for the desktop build.
const ALLOWED_ORIGINS = new Set([
  "https://sols-knowly.vercel.app",
  "http://localhost:8080",
  "http://tauri.localhost",
  "https://tauri.localhost",
]);

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    Vary: "Origin",
  };
  if (ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

// Per-user rate limit within one warm instance (SEC-05, partial).
const recentByUser = new Map<string, number[]>();
const MAX_PREVIEWS_PER_USER_PER_MINUTE = 30;

function rateLimited(userId: string): boolean {
  const now = Date.now();
  const hits = (recentByUser.get(userId) ?? []).filter((at) => now - at < 60 * 1000);
  hits.push(now);
  recentByUser.set(userId, hits);
  return hits.length > MAX_PREVIEWS_PER_USER_PER_MINUTE;
}

const FETCH_TIMEOUT_MS = 5000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface LinkPreview {
  url: string;
  title?: string;
  description?: string;
  image_url?: string;
  site_name?: string;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_m: string, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) && n >= 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
        ? String.fromCodePoint(n)
        : "";
    });
}

/**
 * Parse og:/twitter: meta tags out of a page's HTML. Same logic as
 * `parseOpenGraph` in `src/lib/social/chat-express.ts` (kept in sync
 * by hand — edge functions cannot import repo source).
 */
function parseOpenGraph(html: string, pageUrl: string): LinkPreview {
  const preview: LinkPreview = { url: pageUrl };
  const meta = (property: string): string | null => {
    const patterns = [
      new RegExp(`<meta[^>]+property=["']${property}["'][^>]+content=["']([^"']+)["']`, "i"),
      new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${property}["']`, "i"),
    ];
    for (const pattern of patterns) {
      const match = html.match(pattern);
      if (match?.[1]) return decodeHtmlEntities(match[1].trim());
    }
    return null;
  };
  const namedMeta = (name: string): string | null => {
    const match = html.match(
      new RegExp(`<meta[^>]+name=["']${name}["'][^>]+content=["']([^"']+)["']`, "i"),
    );
    return match?.[1] ? decodeHtmlEntities(match[1].trim()) : null;
  };
  // Twitter cards use name=, Open Graph uses property= — check both.
  const title = meta("og:title") ?? namedMeta("twitter:title");
  const description =
    meta("og:description") ?? namedMeta("twitter:description") ?? namedMeta("description");
  const image = meta("og:image") ?? namedMeta("twitter:image");
  const siteName = meta("og:site_name");
  const docTitle = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
  if (title) preview.title = title;
  else if (docTitle) preview.title = decodeHtmlEntities(docTitle.trim());
  if (description) preview.description = description;
  if (image) {
    try {
      preview.image_url = new URL(image, pageUrl).toString();
    } catch {
      preview.image_url = image;
    }
  }
  if (siteName) preview.site_name = siteName;
  return preview;
}

function isBlockedIpv4(host: string): boolean {
  const parts = host.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  return (
    a === 0 || // 0.0.0.0/8 "this host"
    a === 10 || // private
    a === 127 || // loopback
    (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 CGNAT
    (a === 169 && b === 254) || // link-local / cloud metadata
    (a === 172 && b >= 16 && b <= 31) || // private
    (a === 192 && b === 168) || // private
    (a === 192 && b === 0) || // 192.0.0.0/24 IETF special registry
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    a >= 240 // reserved + broadcast
  );
}

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return true;
  }
  if (isBlockedIpv4(host)) return true;
  if (host.includes(":")) {
    // IPv6 literal: loopback, unspecified, link-local fe80::/10,
    // unique-local fc00::/7, and IPv4-mapped forms of blocked IPv4.
    if (host === "::1" || host === "::") return true;
    if (/^fe[89ab]/.test(host)) return true;
    if (/^f[cd]/.test(host)) return true;
    const mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped && isBlockedIpv4(mapped[1])) return true;
    if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(host)) return true;
  }
  return false;
}

/**
 * DNS-rebinding defence: resolve the hostname and refuse if any
 * answer is a blocked address. Where the runtime has no resolveDns
 * this degrades to the literal-host checks (the fetch still carries
 * no credentials and only meta tags are returned).
 */
async function resolvesToBlocked(hostname: string): Promise<boolean> {
  const resolveDns = (
    Deno as unknown as {
      resolveDns?: (host: string, type: string) => Promise<string[]>;
    }
  ).resolveDns;
  if (!resolveDns || isBlockedIpv4(hostname) || hostname.includes(":")) return false;
  try {
    const [a, aaaa] = await Promise.all([
      resolveDns(hostname, "A").catch(() => [] as string[]),
      resolveDns(hostname, "AAAA").catch(() => [] as string[]),
    ]);
    return [...a, ...aaaa].some((ip) => isBlockedHost(ip));
  } catch {
    return false;
  }
}

async function isFetchableUrl(url: URL): Promise<boolean> {
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (isBlockedHost(url.hostname)) return false;
  if (await resolvesToBlocked(url.hostname)) return false;
  return true;
}

/** Verify the caller is a signed-in user, not just the anon key. */
async function authenticatedUserId(req: Request): Promise<string | null> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const authorization = req.headers.get("authorization") ?? "";
  if (!supabaseUrl || !authorization.toLowerCase().startsWith("bearer ")) return null;
  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { Authorization: authorization, apikey: anonKey },
    });
    if (!res.ok) return null;
    const user = (await res.json()) as { id?: unknown; role?: unknown };
    return typeof user.id === "string" && user.role !== "anon" ? user.id : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  const CORS_HEADERS = corsHeaders(req);
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const userId = await authenticatedUserId(req);
  if (!userId) {
    return new Response(JSON.stringify({ error: "Sign in to preview links" }), {
      status: 401,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
  if (rateLimited(userId)) {
    return new Response(JSON.stringify({ error: "Too many link previews — slow down" }), {
      status: 429,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Bad JSON body" }), {
      status: 400,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
  const url = (body as { url?: unknown }).url;
  if (typeof url !== "string" || url.length === 0 || url.length > 2048) {
    return new Response(JSON.stringify({ error: "Provide a url" }), {
      status: 400,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return new Response(JSON.stringify({ error: "Not a valid URL" }), {
      status: 400,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
  // Strip credentials/fragment: never fetch or cache them (SEC-16).
  parsed.username = "";
  parsed.password = "";
  parsed.hash = "";
  if (!(await isFetchableUrl(parsed))) {
    return new Response(JSON.stringify({ error: "Only public http(s) links" }), {
      status: 400,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
  const canonical = parsed.toString();

  // Cache first (best-effort: a missing table or missing secrets just skips it).
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const cache = supabaseUrl && serviceKey ? createClient(supabaseUrl, serviceKey) : null;
  if (cache) {
    try {
      const { data } = await cache
        .from("link_previews")
        .select("title, description, image_url, site_name, fetched_at")
        .eq("url", canonical)
        .maybeSingle();
      if (data && Date.now() - Date.parse(data.fetched_at as string) < CACHE_TTL_MS) {
        const preview: LinkPreview = { url: canonical };
        if (data.title) preview.title = data.title as string;
        if (data.description) preview.description = data.description as string;
        if (data.image_url) preview.image_url = data.image_url as string;
        if (data.site_name) preview.site_name = data.site_name as string;
        return new Response(JSON.stringify(preview), {
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        });
      }
    } catch {
      // Cache unreadable — fetch live below.
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let response: Response | null = null;
  let finalUrl = canonical;
  try {
    // Manual redirects: every hop is re-validated, so a public URL
    // cannot 302 into loopback/metadata space (SEC-04).
    let current = canonical;
    for (let hop = 0; hop <= 3; hop++) {
      const res = await fetch(current, {
        signal: controller.signal,
        redirect: "manual",
        headers: {
          "User-Agent": "KnowlyLinkPreview/1.0 (+https://sols-knowly.vercel.app)",
          Accept: "text/html,application/xhtml+xml",
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        await res.body?.cancel().catch(() => {});
        if (!location || hop === 3) {
          response = null;
          break;
        }
        const next = new URL(location, current);
        next.username = "";
        next.password = "";
        next.hash = "";
        if (!(await isFetchableUrl(next))) {
          response = null;
          break;
        }
        current = next.toString();
        finalUrl = current;
        continue;
      }
      response = res;
      finalUrl = current;
      break;
    }
  } catch {
    response = null;
  }
  if (!response || !response.ok) {
    clearTimeout(timeout);
    await response?.body?.cancel().catch(() => {});
    return new Response(JSON.stringify({ url: canonical }), {
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!/text\/html/i.test(contentType)) {
    clearTimeout(timeout);
    await response.body?.cancel().catch(() => {});
    return new Response(JSON.stringify({ url: canonical }), {
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
  const reader = response.body?.getReader();
  let html = "";
  if (reader) {
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        html += decoder.decode(value, { stream: true });
        if (html.length > MAX_BODY_BYTES) {
          await reader.cancel().catch(() => {});
          break;
        }
      }
      html += decoder.decode();
    } catch {
      // Partial HTML still parses — the meta tags are in <head>.
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // Ignore.
      }
    }
  }
  clearTimeout(timeout);
  const preview = parseOpenGraph(html, finalUrl);
  preview.url = canonical;
  // Field caps + image scheme/host hygiene before caching/rendering.
  if (preview.title) preview.title = preview.title.slice(0, 300);
  if (preview.description) preview.description = preview.description.slice(0, 500);
  if (preview.site_name) preview.site_name = preview.site_name.slice(0, 100);
  if (preview.image_url) {
    try {
      const imageUrl = new URL(preview.image_url);
      if (
        (imageUrl.protocol !== "http:" && imageUrl.protocol !== "https:") ||
        isBlockedHost(imageUrl.hostname)
      ) {
        delete preview.image_url;
      }
    } catch {
      delete preview.image_url;
    }
  }

  if (cache) {
    try {
      await cache
        .from("link_previews")
        .delete()
        .lt("fetched_at", new Date(Date.now() - CACHE_TTL_MS).toISOString());
      await cache.from("link_previews").upsert({
        url: canonical,
        title: preview.title ?? null,
        description: preview.description ?? null,
        image_url: preview.image_url ?? null,
        site_name: preview.site_name ?? null,
        fetched_at: new Date().toISOString(),
      });
    } catch {
      // Caching must never fail the preview itself.
    }
  }

  return new Response(JSON.stringify(preview), {
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
});

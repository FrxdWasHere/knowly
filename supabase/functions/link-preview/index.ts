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
 * Safety: only http(s) URLs; localhost / private-IP hosts are refused
 * (no SSRF into the Supabase network); 5 s timeout; 2 MB body cap;
 * the page is never executed, only its meta tags are read.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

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
      return Number.isFinite(n) ? String.fromCodePoint(n) : "";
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

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true;
  // Private / link-local / loopback ranges (dotted-quad only; DNS names
  // that resolve privately are the caller's problem at this layer, and
  // the fetch below never carries Supabase credentials).
  if (/^(10|127|172\.(1[6-9]|2\d|3[01])|192\.168|169\.254)\./.test(host)) return true;
  if (host === "metadata.google.internal") return true;
  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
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
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || isBlockedHost(parsed.hostname)) {
    return new Response(JSON.stringify({ error: "Only public http(s) links" }), {
      status: 400,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
  const canonical = parsed.toString();

  // Cache first (best-effort: a missing table or missing secrets just skips it).
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const cache =
    supabaseUrl && serviceKey
      ? createClient(supabaseUrl, serviceKey)
      : null;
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
  let response: Response;
  try {
    response = await fetch(canonical, {
      signal: controller.signal,
      headers: {
        "User-Agent": "KnowlyLinkPreview/1.0 (+https://sols-knowly.vercel.app)",
        Accept: "text/html,application/xhtml+xml",
      },
    });
  } catch {
    clearTimeout(timeout);
    return new Response(JSON.stringify({ url: canonical }), {
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
  clearTimeout(timeout);
  if (!response.ok) {
    return new Response(JSON.stringify({ url: canonical }), {
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!/text\/html/i.test(contentType)) {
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
        if (html.length > MAX_BODY_BYTES) break;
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
  const preview = parseOpenGraph(html, canonical);

  if (cache) {
    try {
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

/**
 * Standalone error page. Always light, by design: it renders when theming
 * itself may be broken, so it pins its own light tokens and never reads
 * the app theme, the .dark class, or localStorage.
 */
export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>This page didn't load</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      :root {
        color-scheme: light;
        /* Plain hex: the old oklch() values are dropped by Chromium 109,
           and this page must render even when theming itself is broken.
           Each value is the oklch colour gamut-mapped to sRGB. */
        --background: #fcf9f3;
        --foreground: #1b1610;
        --surface: #ffffff;
        --surface-2: #f2ede2;
        --primary: #c1282e;
        --primary-foreground: #ffffff;
        --muted-foreground: #5a5249;
        --border: #1b1610;
        --shadow: #1b1610;
      }
      * { box-sizing: border-box; }
      body {
        font: 15px/1.5 "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        background: var(--background);
        color: var(--foreground);
        display: grid;
        place-items: center;
        min-height: 100vh;
        margin: 0;
        padding: 1.5rem;
      }
      .card {
        max-width: 28rem;
        width: 100%;
        text-align: center;
        padding: 2rem;
        border: 2px solid var(--border);
        background: var(--surface);
        border-radius: 1rem;
        box-shadow: 6px 6px 0 var(--shadow);
      }
      h1 {
        font-family: "Space Grotesk", ui-sans-serif, system-ui, sans-serif;
        font-size: 1.5rem;
        letter-spacing: -0.02em;
        margin: 0 0 0.5rem;
      }
      p { color: var(--muted-foreground); margin: 0 0 1.5rem; }
      .actions { display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap; }
      a, button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 2.75rem;
        padding: 0.625rem 1rem;
        border-radius: 0.5rem;
        font: inherit;
        font-weight: 700;
        cursor: pointer;
        text-decoration: none;
        border: 2px solid var(--border);
      }
      a:focus-visible, button:focus-visible {
        outline: 2px solid var(--primary);
        outline-offset: 2px;
      }
      .primary {
        background: var(--primary);
        color: var(--primary-foreground);
        box-shadow: 3px 3px 0 var(--shadow);
      }
      .secondary { background: var(--surface-2); color: var(--foreground); }
      @media (max-width: 380px) {
        .actions { flex-direction: column; }
        a, button { width: 100%; }
      }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>This page didn't load</h1>
      <p>Something went wrong on our end. You can try refreshing or head back home.</p>
      <div class="actions">
        <button class="primary" onclick="location.reload()">Try again</button>
        <a class="secondary" href="/">Go home</a>
      </div>
    </div>
  </body>
</html>`;
}

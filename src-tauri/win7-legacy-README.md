# Knowly — Windows 7 legacy build

One repo, two Windows installers. The normal build targets Windows 10/11
with the evergreen WebView2 runtime. This legacy build targets Windows 7
(and 8/8.1) by pinning the whole Windows shell to the last versions that
still support it. **Linux and macOS are unaffected — this is Windows-only.**

## The recipe (all verified)

| Piece            | Pinned version                                                | Why                                                                                |
| ---------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Tauri            | 2.11.x (Cargo.toml pins 2.11.3; the lockfile resolves 2.11.5) | Last Tauri with Windows 7 support; 2.12 dropped it (tauri RFC #15579)              |
| Rust toolchain   | 1.77.2                                                        | Last Rust with built-in Windows 7 support                                          |
| WebView2 runtime | 109 (fixed version)                                           | Last runtime for Windows 7/8/8.1; Chromium 109, no security updates since Jan 2023 |

The frontend needs no JS polyfills for Chromium 109: `structuredClone`,
`Object.hasOwn`, `String.replaceAll` are all native there. The remaining
frontend work is CSS: `color-mix()` and `oklch()` need Chrome 111, so the
legacy build re-processes the built CSS with Lightning CSS targeting
Chrome 109 (see `KNOWLY_LEGACY_WIN7` in `vite.config.ts`).

## What is in this repo

- `vite.config.ts` — `KNOWLY_LEGACY_WIN7=1` sets `build.target: "chrome109"`
  and runs the emitted CSS through Lightning CSS with targets Chrome 109.
  The default build is untouched when the flag is absent.
- `tauri.windows.win7.conf.json` (this folder) — build overlay for
  `tauri build --config`: NSIS installer + the WebView2 109 fixed runtime.
  The `path` is a **placeholder**: the runtime folder is NOT in the repo
  (about 180 MB — far too large to commit) and must be placed in
  `src-tauri/` before building, as described below.
- `win7-thunk-rs.patch` (this folder) — the WebView2 loader patch
  (thunk-rs 0.3, `win7` feature; see below). It is NOT applied on main:
  apply it by hand on the Windows build host before building the legacy
  installer, and revert it afterwards. Do not ship a legacy installer
  believing the loader fix is in the code when the patch was never applied.

## Getting the WebView2 109 fixed runtime (manual step)

There is no verified stable download URL for the 109 fixed-version `.cab`,
so this step is manual. Do it once on the machine that builds the installer:

1. Go to the **Microsoft Update Catalog**
   (https://www.catalog.update.microsoft.com/) and search for
   **"Microsoft Edge-WebView2 Runtime Version 109"**. Download the
   **x64** update — build **109.0.1518.140** is the commonly cited final
   build (the overlay references the `109.0.1518.78` fixed-runtime folder
   name used by other Tauri apps; either 109.x build works — if you
   download a different 109.x build, update the `path` in
   `tauri.windows.win7.conf.json` to match the folder name you extract).
2. The download is a `.cab`. Open it with 7-Zip or `expand` and extract
   its contents into `src-tauri/` so you end up with a folder like:
   `src-tauri/Microsoft.WebView2.FixedVersionRuntime.109.0.1518.78.x64/`
   (it must contain `msedgewebview2.exe` and the runtime DLLs).
3. Never commit this folder. It is gitignored (see `.gitignore`).

Alternative for a first smoke test only: install WebView2 109 directly on
the Windows 7 target machine from the same Update Catalog download (run
the extracted installer with `--msedgewebview --system-level`), then a
normal evergreen build will find the installed runtime. That tests the app
without the bundling step — but for distribution, bundle the fixed runtime
with the overlay above.

## The WebView2 loader patch (thunk-rs) — apply by hand, not on main

The stock WebView2 loader statically links `WebView2LoaderStatic.lib`,
which fails on Windows 7. The fix is a build-time patch — thunk-rs 0.3
with the `win7` feature, adding a `thunk::thunk()` call at the top of
`src-tauri/build.rs` — verified in Fred's local `knowly-legacy` folder,
where the patched build runs, logs in and prints on Windows 7.

The patch lives in this repo at `src-tauri/win7-thunk-rs.patch` (item 108)
but is deliberately NOT applied on main: it would run on every build,
including macOS/Linux CI, for a Windows-7-only loader fix. Apply it on the
Windows host as part of the legacy build, and revert it when done:

```powershell
git apply src-tauri/win7-thunk-rs.patch
# ... build the installer (below) ...
git checkout -- src-tauri/Cargo.toml src-tauri/build.rs
```

Check it still applies cleanly before each legacy build
(`git apply --check src-tauri/win7-thunk-rs.patch`); if `Cargo.toml` or
`build.rs` drifted, the patch needs rebasing by hand.

## Building locally (on a Windows host)

Prerequisites: Node 22+, Rust via rustup, Visual Studio Build Tools
("Desktop development with C++" — the MSVC linker Tauri needs).

```powershell
git checkout main
git pull
npm install

# Pin the Rust toolchain for this repo folder only:
rustup toolchain install 1.77.2
rustup override set 1.77.2

# Apply the WebView2 loader patch (see above) — without it the
# installer can fail on Windows 7:
git apply src-tauri/win7-thunk-rs.patch

# Build the Win7 installer (NSIS). The legacy flag switches the frontend
# target to Chrome 109 + the CSS post-process; --config applies the
# fixed-runtime overlay:
$env:KNOWLY_LEGACY_WIN7 = "1"
npm run desktop:build -- --bundles nsis --config src-tauri/tauri.windows.win7.conf.json

# Revert the loader patch afterwards:
git checkout -- src-tauri/Cargo.toml src-tauri/build.rs
```

The installer lands at
`src-tauri\target\release\bundle\nsis\Knowly_5.2.4_x64-setup.exe`
(version follows `package.json`).

To build the normal Windows 10/11 installer instead, skip the toolchain
pin, unset the flag, and drop `--config`:

```powershell
npm run desktop:build -- --bundles nsis
```

## CI

No CI for the legacy build — deliberately out of scope for now. The
Win7 installer is built locally on a Windows host (see above); there is
no GitHub Actions workflow for it.

## What is still NOT verified

- **No Windows build has run.** Nothing here has been compiled for
  Windows anywhere yet — the Linux CI/dev machine cannot build the
  Windows installer. The first real test is Fred's Windows host, using
  the local build above.
- **No Windows 7 runtime test.** No Win7 machine exists in this loop.
- **`windows-sys` 0.61 question.** The lock file has `windows-sys 0.61.2`
  / `windows 0.61.3`, and Tauri RFC #15579 says windows-rs drops
  Windows 7 starting with `windows@0.62` / `windows-sys@0.61` (a DeepWiki
  page claims 0.61.2 still works on Win7 with platform updates —
  conflicting signals). Only a Windows build + Win7 runtime test resolves
  this. If 0.61 is a problem, the fix would be pinning `windows-sys` to
  0.59.x, which may conflict with what Tauri 2.11.5 / wry 0.55.1 require.
- **CSS post-process: measured, mostly effective.** The Lightning CSS
  pass converts all 122 literal `oklch()` values in the built CSS to hex
  (+ `lab()` fallbacks) — this is what makes the theme variables readable
  in Chromium 109 at all. The resolver pass then resolves 247 of the 384
  `color-mix()` declarations to plain `rgb()`/hex. What remains: 137
  declarations the resolver cannot fix — variables set at runtime via
  inline styles (the document/exam print themes: `--exam-accent`,
  `--document-accent`, …) and 3 `currentcolor` mixes. Important context,
  measured on the real build output: Tailwind emits a fallback rule
  (plain `var()` color, full opacity) alongside every `@supports
(color: color-mix(...))` block, so in Chromium 109 the app still renders
  with correct colors — the accepted legacy trade-off is that **opacity
  effects are lost** (everything renders at full opacity). Exactly one
  declaration (a `currentcolor` placeholder mix) has no fallback and is
  dropped in 109 — cosmetic. The 70 runtime-generated `color-mix()`
  strings in `.ts`/`.tsx` source and 29 inline `oklch()` uses in
  `.ts`/`.tsx` (10 in `.tsx`, in `module-paper.tsx`; 19 in `.ts`) are
  likewise untouched by any build-time tool and remain open work.
  (Counts re-measured 7 Dec 2026 on the real build output: the old
  "244 of 381" and "~196 runtime strings" figures had drifted.)
- **WebView2 109 is end-of-life.** No security updates since January 2023.
  Shipping it is a known, accepted trade-off for reaching Windows 7 —
  the app holds Supabase sessions in that engine. Do not present the
  legacy build as secure; present it as the only way to reach Win7.
- **The freeze.** Keeping the Win7 build alive means the whole repo stays
  on Tauri 2.11.x and every Rust dependency must keep working under
  Rust 1.77.2. If a dependency ever needs newer Rust or Tauri 2.12+, the
  choice is to drop Win7 or fork at that point — not now.

# Third-party notices

Knowly's own materials are licensed under CC BY-NC-SA 4.0 (see [LICENSE](LICENSE)). Knowly is built with the third-party open-source packages below, each under its own license. Versions are the exact versions resolved in `package-lock.json` (checked 30 Dec 2026 against all 45 direct runtime dependencies in `package.json`); the lockfile remains the exact record, and this file must be re-checked whenever dependencies change.

## Runtime dependencies (npm, direct)

| Package                      | Version  | License                   |
| ---------------------------- | -------- | ------------------------- |
| @astryxdesign/core           | 0.7.26   | MIT                       |
| @astryxdesign/theme-neutral  | 0.7.26   | MIT                       |
| @fontsource/dm-sans          | 5.3.1    | OFL-1.1                   |
| @fontsource/jetbrains-mono   | 5.3.1    | OFL-1.1                   |
| @fontsource/space-grotesk    | 5.3.1    | OFL-1.1                   |
| @radix-ui/react-alert-dialog | 1.1.23   | MIT                       |
| @radix-ui/react-dialog       | 1.1.23   | MIT                       |
| @radix-ui/react-label        | 2.1.15   | MIT                       |
| @radix-ui/react-select       | 2.3.7    | MIT                       |
| @radix-ui/react-slot         | 1.3.3    | MIT                       |
| @stylexjs/stylex             | 0.19.2   | MIT                       |
| @supabase/supabase-js        | 2.119.0  | MIT                       |
| @tailwindcss/vite            | 4.3.3    | MIT                       |
| @tanstack/react-query        | 5.102.8  | MIT                       |
| @tanstack/react-router       | 1.170.41 | MIT                       |
| @tanstack/react-start        | 1.168.60 | MIT                       |
| @tanstack/router-plugin      | 1.168.42 | MIT                       |
| @tauri-apps/api              | 2.11.1   | Apache-2.0 OR MIT         |
| class-variance-authority     | 0.7.1    | Apache-2.0                |
| clsx                         | 2.1.1    | MIT                       |
| cmdk                         | 1.1.1    | MIT                       |
| docx                         | 9.13.0   | MIT                       |
| idb                          | 8.0.4    | ISC                       |
| jspdf                        | 4.2.1    | MIT                       |
| jszip                        | 3.10.2   | (MIT OR GPL-3.0-or-later) |
| katex                        | 0.19.1   | MIT                       |
| lucide-react                 | 0.575.0  | ISC                       |
| mammoth                      | 1.13.0   | BSD-2-Clause              |
| pdfjs-dist                   | 6.4.299  | Apache-2.0                |
| perfect-freehand             | 1.2.3    | MIT                       |
| qrcode                       | 1.5.4    | MIT                       |
| react                        | 19.3.0   | MIT                       |
| react-dom                    | 19.3.0   | MIT                       |
| react-markdown               | 10.1.0   | MIT                       |
| rehype-katex                 | 7.0.1    | MIT                       |
| remark-gfm                   | 4.0.1    | MIT                       |
| remark-math                  | 6.0.0    | MIT                       |
| remark-parse                 | 11.0.0   | MIT                       |
| sonner                       | 2.0.8    | MIT                       |
| tailwind-merge               | 3.6.0    | MIT                       |
| tailwindcss                  | 4.3.3    | MIT                       |
| tw-animate-css               | 1.4.0    | MIT                       |
| unified                      | 11.0.5   | MIT                       |
| vite-tsconfig-paths          | 6.1.1    | MIT                       |
| zod                          | 4.6.7    | MIT                       |

Notes:

- Fonts (Space Grotesk, DM Sans, JetBrains Mono) are bundled locally via Fontsource under the SIL Open Font License 1.1; Knowly makes no request to a font CDN.
- Icons are Lucide (ISC).
- JSZip is dual-licensed (MIT OR GPL-3.0-or-later); Knowly uses it under the MIT option. `@tauri-apps/api` is dual-licensed (Apache-2.0 OR MIT).
- Development-only dependencies (build, test, and lint tooling) are listed in `package.json` under `devDependencies` and are not shipped in the app.

## Known gaps in this file (not yet inventoried)

- **Transitive npm dependencies** are not listed exhaustively. Notable ones
  verified in the lockfile on 30 Dec 2026: `lightningcss` (MPL-2.0),
  `caniuse-lite` (CC-BY-4.0), `argparse` (Python-2.0), and `dompurify`
  (MPL-2.0 OR Apache-2.0). A generated full inventory (with a CI divergence
  check) is still owed.
- **Cargo crates** (536 packages in `src-tauri/Cargo.lock` at the 29 Dec 2026
  audit) ship inside the desktop/Android binaries and have no notices here
  yet.
- **Gradle/AndroidX dependencies** in the Android build likewise have no
  notices here yet.

Until those inventories land, this file must not be described as a complete
third-party license inventory.

## Services

Knowly optionally talks to Supabase (auth, database, storage, realtime), is hosted on Vercel, and can query Tenor for GIF search when a user uses that feature. These are services, not bundled code; see the in-app Privacy Policy for what each one sees.

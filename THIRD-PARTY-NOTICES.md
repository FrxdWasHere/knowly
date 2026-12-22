# Third-party notices

Knowly's own materials are licensed under CC BY-NC-SA 4.0 (see [LICENSE](LICENSE)). Knowly is built with the third-party open-source packages below, each under its own license. Versions are those pinned in `package.json` at the time of writing; the lockfile is the exact record.

## Runtime dependencies

| Package                      | Version  | License                   |
| ---------------------------- | -------- | ------------------------- |
| @astryxdesign/core           | 0.7.26   | MIT                       |
| @astryxdesign/theme-neutral  | 0.7.26   | MIT                       |
| @stylexjs/stylex             | 0.19.2   | MIT                       |
| @fontsource/dm-sans          | 5.3.1    | OFL-1.1                   |
| @fontsource/jetbrains-mono   | 5.3.1    | OFL-1.1                   |
| @fontsource/space-grotesk    | 5.3.1    | OFL-1.1                   |
| @radix-ui/react-alert-dialog | 1.2.4    | MIT                       |
| @radix-ui/react-dialog       | 1.3.4    | MIT                       |
| @radix-ui/react-label        | 2.1.20   | MIT                       |
| @radix-ui/react-select       | 2.4.4    | MIT                       |
| @radix-ui/react-slider       | 1.6.4    | MIT                       |
| @radix-ui/react-slot         | 1.5.3    | MIT                       |
| @radix-ui/react-switch       | 1.4.4    | MIT                       |
| @supabase/supabase-js        | 2.120.0  | MIT                       |
| @tailwindcss/vite            | 4.3.5    | MIT                       |
| @tanstack/react-query        | 5.108.7  | MIT                       |
| @tanstack/react-router       | 1.170.41 | MIT                       |
| @tanstack/react-start        | 1.168.60 | MIT                       |
| @tanstack/router-plugin      | 1.168.42 | MIT                       |
| class-variance-authority     | 0.7.1    | Apache-2.0                |
| clsx                         | 2.1.1    | MIT                       |
| cmdk                         | 1.1.1    | MIT                       |
| docx                         | 9.16.2   | MIT                       |
| idb                          | 8.0.4    | ISC                       |
| jspdf                        | 4.2.1    | MIT                       |
| jszip                        | 3.10.2   | (MIT OR GPL-3.0-or-later) |
| katex                        | 0.19.1   | MIT                       |
| lucide-react                 | 0.575.0  | ISC                       |
| mammoth                      | 1.13.1   | BSD-2-Clause              |
| pdfjs-dist                   | 6.5.438  | Apache-2.0                |
| perfect-freehand             | 1.2.3    | MIT                       |
| qrcode                       | 1.5.4    | MIT                       |
| react                        | 19.3.1   | MIT                       |
| react-dom                    | 19.3.1   | MIT                       |
| react-markdown               | 10.1.0   | MIT                       |
| rehype-katex                 | 7.0.1    | MIT                       |
| remark-gfm                   | 4.0.1    | MIT                       |
| remark-math                  | 6.0.0    | MIT                       |
| sonner                       | 2.0.8    | MIT                       |
| tailwind-merge               | 3.7.3    | MIT                       |
| tailwindcss                  | 4.3.5    | MIT                       |
| tw-animate-css               | 1.4.0    | MIT                       |
| vite-tsconfig-paths          | 6.1.1    | MIT                       |
| zod                          | 4.6.7    | MIT                       |

Notes:

- Fonts (Space Grotesk, DM Sans, JetBrains Mono) are bundled locally via Fontsource under the SIL Open Font License 1.1; Knowly makes no request to a font CDN.
- Icons are Lucide (ISC).
- JSZip is dual-licensed (MIT OR GPL-3.0-or-later); Knowly uses it under the MIT option.
- Development-only dependencies (build, test, and lint tooling) are listed in `package.json` under `devDependencies` and are not shipped in the app.

## Services

Knowly optionally talks to Supabase (auth, database, storage, realtime), is hosted on Vercel, and can query Tenor for GIF search when a user uses that feature. These are services, not bundled code; see the in-app Privacy Policy for what each one sees.

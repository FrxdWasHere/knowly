# Knowly

**A free, local-first study workspace that gets you.** Notes, decks, courses, reviewers, and reviews in one place — built by a student, for students, and free for everyone.

[![License: CC BY-NC-SA 4.0](https://img.shields.io/badge/license-CC%20BY--NC--SA%204.0-C1282E)](LICENSE)
[![Live site](https://img.shields.io/badge/live-sols--knowly.vercel.app-1B1610)](https://sols-knowly.vercel.app)
[![Version](https://img.shields.io/badge/version-6.0.0-8A4ADA)](package.json)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-C1282E)](CONTRIBUTING.md)

[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![TypeScript 5](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-FFC131?logo=tauri&logoColor=black)](https://tauri.app)
[![Supabase optional](https://img.shields.io/badge/Supabase-optional-3FCF8E?logo=supabase&logoColor=black)](https://supabase.com)

**Use it now:** [sols-knowly.vercel.app](https://sols-knowly.vercel.app) — no account needed to start studying locally. The screenshots below show Alex's stocked demo workspace, which ships with the app as sample data.

![Knowly landing page: "A study app that gets you" with the dashboard preview](docs/screenshots/landing.png)

![Knowly dashboard with Alex's demo data: Daily Review, streak, and decks in progress](docs/screenshots/dashboard.png)

## What Knowly is

Knowly started as one Grade 10 student's attempt at making Gizmo, with more features, free for everyone — term reviewers shared with classmates grew into a whole study workspace. It is **local-first**: your library lives on your device and works offline, with optional free account sync when you want it.

Knowly calls **no AI service**. Instead, **Prompt Forge** writes a sharp, ready-to-paste prompt for whatever LLM you already use — ChatGPT, Gemini, Claude, a local model — and Knowly validates and imports the JSON that comes back as a deck, course, or module. Your material, your model, no extra subscription.

No ads. No analytics or trackers. No subscription, no trial that ends.

## Features

- **Decks** — nine question types (flashcard, multiple choice, multiple select, true/false, fill in the blank, short answer, ordering, matching, and word bank), spaced repetition with a Daily Review queue, weak-spot drills, cram mode, XP, streaks, and achievements. Answers are shuffled everywhere they appear.
- **Courses and modules** — structured lessons with markdown, LaTeX math, checkpoint questions, and text/graphic content blocks: timelines, worked problem sets, comparison tables with hide-and-recall, flowcharts, charts, reading passages, vocabulary banks, formula blocks, mind maps, and scenarios.
- **Cheat sheets and notebooks** — reviewer pages and a handwritten notebook canvas with pen, highlighter, shapes, sticky notes, study tape, page templates, and PDF import and annotation.
- **Print studio** — flashcards tiled onto A4 (and other paper sizes) with cut guides and true duplex backs, plus themed print layouts for exams, cheat sheets, courses, and modules. DOCX export included.
- **Prompt Forge** — bring-your-own-LLM generation for decks, courses, and modules, with strict JSON schemas validated on import. Content blocks and LaTeX/math/science notation are added as needed.
- **Study with your class** — optional account features: friends, chat, study rooms, live multiplayer review, async duels, weekly XP leagues, streak races, and an activity feed. Chat, duels, and leagues run between friends; study rooms are open to any signed-in user who has the room code, so treat room codes like invite links.
- **Offline and portable** — installable as a PWA, works signed out, exports and imports your whole library as JSON. The demo profile (Alex Rivera) is local sample data: loading it the first time fetches its bundled sample files from the site, and after that it runs entirely on your device.

## Getting started

Prerequisites: **Node.js 22+** and npm.

```bash
npm install
npm run dev        # http://localhost:8080
npm run typecheck  # tsc --noEmit
npm test           # Vitest suite
npm run build      # production build
```

Cloud sync is entirely opt-in. To enable it locally, copy [`.env.example`](.env.example) to `.env.local` and fill in your own Supabase project values, then apply the SQL migrations in [`supabase/migrations`](supabase/migrations) in order:

```bash
VITE_SUPABASE_URL=...
VITE_SUPABASE_PUBLISHABLE_KEY=...
```

Without those variables the app still boots and studies fine locally; the Account screen simply shows sync as not configured. Never commit a filled-in `.env.local`, and never put a Supabase service-role key in client configuration — only the publishable key belongs there.

## Desktop and Android

The same codebase ships as a [Tauri](https://tauri.app) desktop app and an Android build. Downloads come from **GitHub Releases only** — Knowly is not in any app store.

Platform floors:

| Platform | Minimum                  |
| -------- | ------------------------ |
| Windows  | Windows 10 (1803+)       |
| Linux    | Ubuntu 24.04 / Debian 13 |
| macOS    | macOS 11 Big Sur         |
| Android  | Android 7.0 (API 24)     |

Building the desktop app needs the Rust toolchain plus your platform's build tools (on Windows, the Visual Studio C++ workload):

```bash
npm run desktop:dev
npm run desktop:build
```

The desktop app keeps its own local library, separate from the website's browser storage — sign in for sync, or move data with a JSON backup.

## Privacy

Knowly is local-first: study features work signed out and offline, with the library in your browser or app storage. Optional account features use Supabase (auth, database, storage, realtime) for sync and friends-only social features; the website is hosted on Vercel; GIF search, when used, queries Tenor; link previews fetch the pasted URL server-side. There are no ads, no product analytics, and no tracking cookies — the app sets no cookies at all.

The in-app Privacy Policy (`/privacy`) describes exactly what is stored where, and Settings → Privacy controls presence, typing, read receipts, activity sharing, and leagues. Third-party packages and their licenses are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Tech stack

- [TanStack Start](https://tanstack.com/start) v1 + [React](https://react.dev) 19 + [TypeScript](https://www.typescriptlang.org)
- [Vite](https://vitejs.dev) 8, [Tailwind CSS](https://tailwindcss.com) v4, shadcn/ui primitives (Radix)
- [Zod](https://zod.dev) schemas for every imported deck, course, and module
- [KaTeX](https://katex.org) for math, custom canvas notebook engine with `perfect-freehand` and pdf.js
- [Tauri](https://tauri.app) 2 for desktop/Android, [Supabase](https://supabase.com) for optional sync and social
- [Vitest](https://vitest.dev) test suite

Design language is **Paper & Ink**: warm paper, espresso ink, coral and grape flat blocks, hard offset shadows, Space Grotesk / DM Sans / JetBrains Mono. See [DESIGN.md](DESIGN.md).

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). In short: fork, branch, keep changes focused, run `npm run typecheck` and `npm test`, and open a pull request. Ground rules that do not bend: no ads, analytics, telemetry, or monetization, ever; local-first stays; social features stay friends-only.

## Security

Please do not open a public issue with exploit details. [SECURITY.md](SECURITY.md) explains how to report a vulnerability privately.

## License

**Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International** (CC BY-NC-SA 4.0) — see [LICENSE](LICENSE) for the full text.

- You can **share, adapt, and remix** Knowly for educational purposes.
- You must provide **attribution** (credit to Frederic Liam De Guzman and the School of Our Lady of La Salette).
- You **cannot use it for commercial purposes**.
- Derivative works must use the **same CC BY-NC-SA 4.0 license**.

Honest note: CC BY-NC-SA is a Creative Commons non-commercial license, not an OSI-approved open-source (FOSS) license — the NonCommercial clause is the difference. Knowly's source is public and you may share and adapt it non-commercially with attribution, but it should not be described as FOSS. Third-party dependencies keep their own (permissive) licenses; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Copyright © 2026 Frederic Liam De Guzman. Knowly's original materials are licensed under CC BY-NC-SA 4.0. Third-party materials are subject to their own licenses.

**Made with love by Frederic Liam De Guzman, for the kind students of the School of Our Lady of La Salette.**

To God be all the glory.

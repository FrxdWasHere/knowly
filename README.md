# 📚 Knowly — The Study Superapp

> **Turn AI-generated question banks into study sessions, structured courses, and handwritten notebooks — flashcards, quizzes, an XP arena, spaced repetition, and real analytics. All in one place, local-first on your device.**

Knowly is a **local-first study superapp** built for students who are tired of juggling five different apps to get through one exam. It does **not** call any AI service itself. Instead, it gives you **Prompt Forge** tools that write strict, ready-to-paste prompts for whatever LLM you already use — ChatGPT, Gemini, Claude, OpenRouter, Ollama, you name it. You bring the resulting JSON back, Knowly validates it, and your entire study library lives in your browser.

No subscriptions. No lock-in. No "your free trial has ended." Just you, your notes, and a workspace that actually respects your time.

---

# Part 1 — Why You Should Use Knowly 🎓

## The problem every student knows

You've got a lecture PDF. You've got a Google Doc of notes. You've got a Quizlet deck someone shared. You've got a Notion page that's half-finished. You've got a photo of the whiteboard. You've got a group chat full of screenshots. And somehow, none of it talks to each other.

Then exam week hits, and you're not studying — you're **organizing**. You're copying things between apps, re-typing flashcards, hunting for that one definition you *know* you wrote down somewhere.

Knowly exists to kill that chaos. It's one workspace where your decks, courses, notebooks, quizzes, and progress all live together — and it works **offline**, on **your** device, with **your** data.

## What makes it a "superapp"

Most study apps do one thing. Knowly does the whole loop:

| You want to… | Knowly gives you… |
|---|---|
| 🃏 **Memorize** | Flashcards, multiple choice, true/false, fill-in-the-blank, short answer, ordering, matching, and word-bank questions |
| 📖 **Understand** | Structured **courses** with modules, lessons, markdown content, and checkpoint questions |
| ✍️ **Write it out** | A full **GoodNotes-style notebook** with pressure-sensitive pen, pencil, highlighter, lasso, shapes, sticky notes, and PDF import |
| 🧠 **Remember long-term** | A real **spaced-repetition (SRS)** scheduler with daily reviews and due-date rings |
| 🎮 **Stay motivated** | XP, levels, streaks, achievements, and a timed **Deck Arena** with lives and combo multipliers |
| 📊 **See what's weak** | Concept heatmaps, weak-spot drills, accuracy trends, and printable progress reports |
| ⏱️ **Focus** | A built-in Pomodoro focus timer tied to your study sessions |
| 📝 **Plan** | Goals, streaks, a timetable, a study journal, and snapshots you can restore |
| 🖨️ **Print** | An exam builder that generates single or bulk papers (as a ZIP), plus print-ready course and module packs |
| ☁️ **Sync (optional)** | Free account sync across devices via Supabase — or stay 100% local |

That's not a flashcard app. That's a **study superapp**.

## The magic trick: you bring the AI, Knowly does the rest

Here's the thing nobody tells you about AI study tools: most of them lock you into *their* model, *their* subscription, *their* servers. Knowly flips that.

1. **Open Prompt Forge.** Pick what you're building — a deck, a course, a module, an expanded deck.
2. **Copy the prompt.** It's a strict, well-engineered prompt that tells your LLM *exactly* what JSON shape to return.
3. **Paste it into your favorite AI.** ChatGPT, Gemini, Claude, whatever you already pay for (or run locally with Ollama).
4. **Bring the JSON back.** Knowly validates it with Zod, catches mistakes, and imports it cleanly.

The result? You get AI-generated study material **without** handing your data to another company, **without** another subscription, and **without** being locked to one model. Your prompts even ask the AI to include **tutor notes** — plain-words explanations, mnemonics, examples, and "why this option is wrong" for every distractor — so your decks arrive *already explained*.

## Built for the way students actually study

### 🃏 Decks that don't overwhelm you
A 200-card deck is a wall. Knowly **fragments** big decks into parts by concept, then into short **rounds of eight**. Each round ends with a recap showing your accuracy, XP, and hearts left. Missed cards come back at the end of the round instead of vanishing. Finish a part and you face **The Forgetting Curve** — a boss round made of your six highest-risk cards, each correct answer a hit on an HP bar.

### ❤️ Hearts, hints, and "think first"
Five hearts per session. A wrong answer costs one. Under every card sit three buttons — **Hint**, **Reveal**, **Explain** — and multiple-choice options stay hidden behind *Show options* until you've actually tried to recall the answer. That's the difference between *recognizing* and *knowing*.

### 🧠 Spaced repetition that actually schedules
Knowly runs a real SRS scheduler. Cards come back when you're about to forget them, not when you feel like it. The dashboard shows due rings, a forecast, and a daily review queue — so you always know what to study *today*.

### 🎯 Weak spots, cram mode, and leeches
- **Weak Spots** drills the cards and concepts you keep getting wrong.
- **Cram Mode** is a rapid-fire pre-exam blitz that ignores the schedule.
- **Leech Manager** catches cards that keep lapsing and lets you suspend, reset, or rewrite them.

### ✍️ A notebook that feels like paper
The notebook canvas is genuinely good: pressure-sensitive pen and pencil, highlighter, lasso selection, shapes, text, sticky notes, "study tape" you can reveal, images, audio recordings, page templates (lined, grid, Cornell, checklist, graph, music), zoom, PDF import and annotation, full-text search, and PNG/PDF/JSON export. You can even link a notebook page to a course lesson or a deck.

### 🎮 Gamification that isn't cringe
XP, levels, streaks, perfect-quiz bonuses, and unlockable achievements. Spend XP to buy back a heart. Earn 1.5× on hard rounds and 2× on speed runs. It's the kind of feedback loop that makes "one more round" feel easy.

### 📊 Analytics that tell the truth
Concept heatmaps show exactly which topics are cold. Accuracy trends show whether you're actually improving. Printable progress reports give you something to bring to a study group — or to yourself, at 2 a.m., as proof you're making progress.

## Your data is *yours*

- **Local-first.** Decks, courses, progress, XP, streaks, notes, and quiz history all work on your device.
- **Offline by default.** Install it as a PWA and it keeps working after the first visit. The Tauri desktop app runs the same codebase with its own local library.
- **Portable.** Export everything as JSON whenever you want a backup. Import it anywhere.
- **Optional cloud.** Sign in for free account sync across devices — or never sign in at all. Your call.
- **No AI calls, no ads, no analytics.** Knowly doesn't phone home to generate your content — you do that with your own tools. Signing in adds optional Supabase sync and friends-only social features; the study app itself works fully local and signed out.

## Who it's for

Knowly was made **with love by Frederic Liam De Guzman, for the kind students of the School of Our Lady of La Salette** — but it works for anyone who studies anything. Med students memorizing anatomy. Law students drilling cases. Language learners building vocabulary. Anyone who's ever thought, *"I wish all my study stuff lived in one place."*

**To God be all the glory. 🙏**

---

# Part 2 — Under the Hood 🔧

*The rest of this README is for the technically inclined: what Knowly is built on, how it's structured, and how to run, extend, and deploy it.*

## Architecture at a glance

Knowly is a **TanStack Start** application — a full-stack React framework with file-based routing and SSR — that behaves like a local-first SPA. There is no Knowly backend that generates content; the only optional server-side piece is Supabase for auth, sync, and sharing.

```mermaid
flowchart TD
    A[React 19 UI<br/>TanStack Router] --> B[Global Store<br/>src/store/knowly.tsx]
    B --> C[(localStorage<br/>decks, courses, progress, XP)]
    A --> D[Notebook Engine<br/>src/lib/notes]
    D --> E[(IndexedDB<br/>pages, strokes, wallpapers)]
    A --> F[Prompt Forge<br/>src/lib/prompt.ts]
    F --> G[Your LLM<br/>ChatGPT / Gemini / Claude / Ollama]
    G --> H[JSON]
    H --> I[Zod Validation<br/>src/lib/schema.ts]
    I --> B
    A -. optional .-> J[Supabase<br/>auth + sync + sharing]
    J --> K[(Postgres + RLS)]
```

### Tech stack

- **Framework:** [TanStack Start](https://tanstack.com/start) v1 + [React](https://react.dev) 19 + [TypeScript](https://www.typescriptlang.org/)
- **Build tool:** [Vite](https://vitejs.dev/) 8 (with Nitro for server output)
- **Styling:** [Tailwind CSS](https://tailwindcss.com/) v4 + shadcn/ui primitives (Radix)
- **State & data:** in-memory store persisted to `localStorage`; notebooks, pages, and wallpapers in IndexedDB via `idb`
- **Validation:** [Zod](https://zod.dev/) v4 schemas for every imported deck, course, and module
- **Notebooks:** custom canvas rendering + [perfect-freehand](https://github.com/steveruizok/perfect-freehand), [pdf.js](https://mozilla.github.io/pdf.js/) for PDF import, [jsPDF](https://github.com/parallax/jsPDF) for export
- **Documents:** [docx](https://github.com/dolanmiu/docx) for Word export, [JSZip](https://stuk.github.io/jszip/) for bulk paper ZIPs
- **Math:** [KaTeX](https://katex.org/) via `remark-math` / `rehype-katex`
- **UI:** Radix/shadcn primitives, Sonner toasts, Lucide icons, `cmdk` command palette
- **Desktop:** [Tauri](https://tauri.app/) 2 (Rust) in `src-tauri/`
- **Testing:** [Vitest](https://vitest.dev/) — 35 test files across the `src/lib` layer

## Project structure

```text
src/
  routes/                  # TanStack Start file-based routes
    __root.tsx             # Root layout, providers, global head meta
    index.tsx              # Landing page
    login.tsx              # Optional Google/email sign-in
    account.tsx            # Account and cloud-sync controls
    share.$token.tsx       # Public share links
    _authenticated/        # App routes (dashboard, decks, quiz, courses, notes, …)
  components/              # Reusable UI components
    arena/ binder/ brand/ math/ print/ questions/ quiz/
    reading/ share/ srs/ ui/
  store/                   # Global state persisted to localStorage
    knowly.tsx             # The main store (~40 KB)
    auth.tsx               # Supabase auth context
    cloud-sync.tsx         # Sync engine
  lib/                     # ~94 utility modules
    schema.ts              # Zod schemas for decks/courses/modules
    prompt.ts              # Prompt Forge presets
    srs.ts                 # Spaced-repetition scheduler
    gamification.ts        # XP, levels, streaks, achievements
    learning-paths.ts      # Course/module learning paths
    docx-export.ts         # Word export
    exam-print.ts          # Exam builder
    notes/                 # Notebook types, IndexedDB storage, canvas renderer, PDF import
  server.ts                # Server entry
  start.ts                 # TanStack Start config
public/                    # Static assets, PWA manifest, service worker
supabase/migrations/       # SQL migrations (RLS-protected tables)
src-tauri/                 # Tauri 2 desktop shell
```

## Data model & persistence

The core library lives in a single global store ([src/store/knowly.tsx](src/store/knowly.tsx)) that is serialized to `localStorage`. It holds decks, courses, modules, progress, XP, streaks, settings, and quiz history. Notebooks are deliberately kept **separate** in IndexedDB ([src/lib/notes/db.ts](src/lib/notes/db.ts)) because stroke data is large and write-heavy.

Every imported payload is validated against a Zod schema before it touches the store:

- [src/lib/schema.ts](src/lib/schema.ts) — deck and question schemas (9 question types, including `ordering`, `matching`, `word-bank`, and optional `tutor` notes)
- [src/lib/course-schema.ts](src/lib/course-schema.ts) — course structure
- [src/lib/module-schema.ts](src/lib/module-schema.ts) — module/lesson structure

This is the contract between Prompt Forge and the app: the prompt asks the LLM for a specific JSON shape, and the schema enforces it on the way in.

## The notebook engine

Notebooks are a custom canvas renderer, not a third-party library. The element model ([src/lib/notes/types.ts](src/lib/notes/types.ts)) is a discriminated union:

```ts
type NoteElement =
  | StrokeElement   // pen / pencil / highlighter, flat [x, y, pressure] triples
  | TextElement
  | StickyElement
  | TapeElement     // "study tape" that can be revealed
  | ShapeElement    // rect / ellipse / line / arrow
  | ImageElement
  | AudioElement;
```

Pages support templates (blank, lined, grid, dotted, Cornell, checklist, graph, music), optional PDF/image backgrounds, OneNote-style section tabs, and full-text search via extracted `searchText`. Strokes use `perfect-freehand` for pressure-sensitive rendering. PDFs are imported and annotated with `pdf.js`; exports go out as PNG, PDF, or a portable `knowly-notebook` JSON bundle.

## Spaced repetition & gamification

- **SRS** ([src/lib/srs.ts](src/lib/srs.ts)) implements a scheduler with ease factors, lapses, and due-date forecasting. It powers the daily review queue, dashboard due rings, and the "boss round" weighting (`questionWeight()`).
- **Gamification** ([src/lib/gamification.ts](src/lib/gamification.ts)) handles XP, levels, streaks, and achievements. XP is both earned and spent (e.g., buying back a heart for 500 XP).
- **Deck fragmentation** groups cards by concept → tag → subject into parts of ≤20, then into rounds of eight, so large decks stay digestible.

## Optional Supabase sync

Cloud sync is entirely opt-in. Copy [`.env.example`](.env.example) to a root
`.env.local` and fill in the values:

```bash
VITE_SUPABASE_URL=...
VITE_SUPABASE_PUBLISHABLE_KEY=...
```

Then apply the SQL migrations in [supabase/migrations](supabase/migrations) **in order**. The account-state and share-link tables are protected by row-level security.

Sync behavior:

- A device new to an account starts blank and adopts the account copy; the first sync for a brand-new account seeds it from the device.
- Every change — decks, courses, modules, progress, study history, settings, notebooks, restore points, print pages, wallpapers, profile photo — is written back a moment later.
- If another device saves first, this device reloads the account copy and keeps a local recovery backup.
- **Settings → Account & cloud sync** lets you deliberately push this device's library over the cloud copy, reload the cloud copy, or export either side as JSON.

## Getting started

### Prerequisites

- Node.js 22+
- npm 10+

### Install & run

```bash
npm install
npm run dev
```

The dev server starts at `http://localhost:8080`.

### Offline & installed website

The site can be installed from a supported browser and keeps its workspace available offline after the first online visit. Decks, courses, progress, and settings are stored locally; sign-in, cloud sync, sharing, and other network services still need a connection. Shared content, sign-in/account pages, and auth callbacks are not cached for offline use.

The installed website and the regular website share the same browser storage on a device. The Tauri desktop app runs the same codebase but keeps a **separate** local library — sign in for free account sync or use a backup to move data between them.

### Developer hatch

In the development app, click the displayed version in **Settings** seven times to reveal the developer hatch. Set `VITE_DEV_HATCH_PASSWORD` in your ignored root `.env.local` to configure its passphrase; there is no built-in default. A fresh local profile loads the sample data immediately after a successful unlock; replacing an existing profile requires confirmation.

> ⚠️ Vite embeds `VITE_` variables in browser code. This hatch and its passphrase are a **local development convenience, not an authentication or production security boundary.** The developer dashboard is disabled in production builds. Sign out before loading sample data to avoid syncing it to an account; the unlock lasts only for the current app session. Notebook data is stored separately and is left untouched.

### Build

```bash
npm run build
```

### Deploy to Vercel

Vercel sets `VERCEL` during builds, so Knowly automatically uses Nitro's Vercel output there while keeping the Node server output for local and Tauri builds. In Vercel, use `npm run build` and leave the Output Directory override **disabled** — do not set it to `dist`, since this is an SSR app rather than a static-only Vite build. Set the Supabase URL and publishable key in Vercel's environment settings, and allow the deployed callback URLs in Supabase Auth.

### Desktop app

The Tauri shell needs the Rust toolchain and the Visual Studio C++ build tools. Once installed:

```bash
npm run desktop:dev
npm run desktop:build
```

`desktop:dev` runs the same Vite app in the desktop shell; `desktop:build` builds the desktop package. Tauri's configured build command generates the frontend assets first.

## Available scripts

| Script                  | Description                              |
| ----------------------- | ---------------------------------------- |
| `npm run dev`           | Start the Vite dev server                |
| `npm run build`         | Build the web app and offline assets     |
| `npm run build:dev`     | Build in development mode                |
| `npm run preview`       | Preview the production build             |
| `npm run desktop:dev`   | Run the Tauri desktop app in development |
| `npm run desktop:build` | Build the Tauri desktop app              |
| `npm run typecheck`     | Typecheck with TypeScript                |
| `npm run lint`          | Run ESLint                               |
| `npm test`              | Run the Vitest suite                     |
| `npm run format`        | Format with Prettier                     |

## Design language

Knowly uses a **Neo-Brutalist** design system: thick 4px black borders, hard 8px geometric shadows, bold Space Grotesk / DM Sans typography, vibrant color blocking, and deliberate ±1–2° rotations. The full spec lives in [DESIGN.md](DESIGN.md). Shared page headers must wrap actions below the title when space is limited — action groups must never collapse the title column.

## Privacy and third-party services

Knowly is local-first: the study features work signed out and offline, with the library in your browser/app storage. Optional account features use Supabase (auth, database, storage, realtime) for sync and friends-only social features; the website is hosted on Vercel; GIF search, when used, queries Tenor; link previews fetch the pasted URL server-side. There are no ads, no product analytics, and no tracking cookies — the app sets no cookies at all. The in-app Privacy Policy (`/privacy`) describes exactly what is stored where, and Settings → Privacy controls presence, typing, read receipts, activity sharing, and leagues. Third-party packages and their licenses are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md); security reports go through [SECURITY.md](SECURITY.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). In short: fork, branch, keep changes focused, run `npm run typecheck` and `npm test`, and open a pull request. No ads, analytics, telemetry, or monetization — ever.

## License

**Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International** (CC BY-NC-SA 4.0)

This work is licensed under the Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License. See [LICENSE](LICENSE) for the full text.

**Summary:**

- ✅ You can **share, adapt, and remix** Knowly for educational purposes
- ✅ You must provide **attribution** (credit to Frederic Liam De Guzman and the School of Our Lady of La Salette)
- ❌ You **cannot use it for commercial purposes**
- ✅ Any derivative works must use the **same CC BY-NC-SA 4.0 license**

For more information, visit [creativecommons.org/licenses/by-nc-sa/4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)

> Honest note: CC BY-NC-SA is a Creative Commons non-commercial license, not an OSI-approved open-source (FOSS) license — the NonCommercial clause is the difference. Knowly's source is public and you may share and adapt it non-commercially with attribution, but it should not be described as FOSS. Third-party dependencies keep their own (permissive) licenses; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Copyright © 2026 Frederic Liam De Guzman. Knowly's original materials are licensed under CC BY-NC-SA 4.0. Third-party materials are subject to their own licenses.

**Made with love by Frederic Liam De Guzman, for the kind students of the School of Our Lady of La Salette.**
**To God be all the glory! 🙏**
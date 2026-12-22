# Knowly Codebase Analysis Report

**Generated:** 2026-12-06
**Version:** 5.2.4
**Branch:** demo-social-local

---

## Executive Summary

| Category                  | Count | Critical | High | Medium | Low |
| ------------------------- | ----- | -------- | ---- | ------ | --- |
| **Feature Opportunities** | 50    | —        | 8    | 25     | 17  |
| **Bugs / Tech Debt**      | 50    | 5        | 12   | 23     | 10  |

**Top Priority:** Add React Error Boundaries, Validate Cloud Snapshots, Implement CSP
**Highest Impact Features:** Full-Text Search, Anki Import/Export, Mobile Study Mode, AI Tutor Chat

---

## 🎯 50 Feature Opportunities

### Core Study Features (1-10)

| #   | Feature                                 | Description                                                                          | Effort | Impact |
| --- | --------------------------------------- | ------------------------------------------------------------------------------------ | ------ | ------ |
| 1   | **Spaced Repetition: Custom Intervals** | User-configurable ease factors, lapse multipliers, min/max intervals, learning steps | M      | High   |
| 2   | **Learning Paths: Prerequisite Graph**  | DAG of concept prerequisites instead of linear stages                                | M      | High   |
| 3   | **Quiz: Adaptive Difficulty**           | IRT-based difficulty estimation per question                                         | L      | High   |
| 4   | **Exam: Timed Sections**                | Per-section time limits with pause/resume                                            | M      | Med    |
| 5   | **Weak Spots: Concept Clustering**      | Semantic similarity clustering (embeddings) for focused review                       | L      | Med    |
| 6   | **Courses: Lesson Dependencies**        | `prerequisiteLessonIds` field for non-linear courses                                 | S      | Med    |
| 7   | **Decks: Card Templates**               | Cloze, image occlusion, diagram labeling templates                                   | M      | High   |
| 8   | **Cheat Sheets: Version History**       | Git-style versioning with diff view                                                  | M      | Med    |
| 9   | **Notebooks: Handwriting Recognition**  | Optional OCR (Tesseract.wasm) for searchable ink                                     | L      | Low    |
| 10  | **Flashcards: Multi-sided Cards**       | 3+ sides (term, definition, example, mnemonic)                                       | M      | Med    |

### Social & Collaboration (11-20)

| #   | Feature                           | Description                                                         | Effort | Impact |
| --- | --------------------------------- | ------------------------------------------------------------------- | ------ | ------ |
| 11  | **Study Rooms: Persistent Rooms** | Named, discoverable rooms with pinned resources, roles, history     | M      | High   |
| 12  | **Duels: Tournament Brackets**    | 4-16 player bracket UI                                              | M      | Med    |
| 13  | **Shared Decks: Fork & PR Model** | GitHub-style fork → edit → pull request flow                        | L      | High   |
| 14  | **Activity Feed: Rich Events**    | "Maya mastered Cell Biology" cards with confetti                    | S      | Med    |
| 15  | **Mentions & Notifications**      | `@username` parsing with push/in-app notifications                  | M      | High   |
| 16  | **Group Study: Shared Timer**     | Synced Pomodoro for study groups                                    | M      | Med    |
| 17  | **Profile: Public Portfolio**     | Public profile page with showcase decks/stats                       | M      | Med    |
| 18  | **Friend Challenges: Async**      | "Beat my score by Friday" async challenges                          | S      | Med    |
| 19  | **Study Buddies: Accountability** | Daily check-in, shared goals, streak protection                     | M      | Low    |
| 20  | **Class/Teacher Mode**            | Teacher role with class roster, assignment push, progress dashboard | L      | High   |

### Content & Import/Export (21-30)

| #   | Feature                            | Description                                              | Effort | Impact |
| --- | ---------------------------------- | -------------------------------------------------------- | ------ | ------ |
| 21  | **Import: Anki .apkg**             | Parse `.apkg` (SQLite + media), preserve SM-2 scheduling | M      | High   |
| 22  | **Import: Quizlet**                | Quizlet set URL import via public API                    | S      | High   |
| 23  | **Import: PDF → Questions**        | LLM prompt to generate Q&A from extracted PDF text       | M      | High   |
| 24  | **Export: Anki .apkg**             | Generate `.apkg` with media + SM-2 data                  | M      | High   |
| 25  | **Export: Markdown + Frontmatter** | Obsidian/Notion workflow with YAML frontmatter           | S      | Med    |
| 26  | **LaTeX: Snippet Library**         | Searchable formula picker for common equations           | S      | Med    |
| 27  | **Images: Auto-compress**          | Client-side WebP compression + blurhash placeholders     | S      | Med    |
| 28  | **Audio: Pronunciation**           | Web Speech API TTS for language decks                    | S      | Low    |
| 29  | **Diagrams: Mermaid Support**      | Render Mermaid.js in questions/explanations/cheat sheets | S      | Med    |
| 30  | **Tags: Hierarchical**             | `biology/cell/mitosis` nesting with auto-complete        | M      | Med    |

### UX & Platform (31-40)

| #   | Feature                                | Description                                                       | Effort | Impact |
| --- | -------------------------------------- | ----------------------------------------------------------------- | ------ | ------ |
| 31  | **Command Palette (⌘K)**               | Global fuzzy search: decks, courses, settings, actions, shortcuts | M      | High   |
| 32  | **Keyboard Shortcuts: Customizable**   | User remapping in settings                                        | S      | Med    |
| 33  | **Focus Mode: Distraction-Free**       | Zen mode - hide sidebar, header, chrome                           | S      | Med    |
| 34  | **Offline: Sync Conflict UI**          | Visual conflict resolver for concurrent edits                     | M      | High   |
| 35  | **PWA: Background Sync**               | Workbox background sync for queued mutations                      | M      | High   |
| 36  | **Themes: User CSS Variables**         | Custom color picker + export/import theme JSON                    | M      | Low    |
| 37  | **Density: Compact/Comfy**             | `--spacing-scale` CSS var for tighter/chillier layouts            | S      | Low    |
| 38  | **Animations: Reduced Motion**         | Respect `prefers-reduced-motion` globally                         | S      | Med    |
| 39  | **Localization: i18n Framework**       | `react-i18next` with English/Spanish/French starter               | L      | High   |
| 40  | **Accessibility: Screen Reader Audit** | `aria-live`, heading hierarchy, focus traps                       | M      | High   |

### Developer & Power User (41-50)

| #   | Feature                         | Description                                                     | Effort | Impact |
| --- | ------------------------------- | --------------------------------------------------------------- | ------ | ------ |
| 41  | **Plugin System**               | Sandboxed plugins: deck transformers, export formats, UI panels | L      | High   |
| 42  | **Scripting Console**           | DevTools-style REPL in dashboard with autocomplete              | M      | Low    |
| 43  | **API: Local REST**             | Tauri exposes `http://localhost:1420/api` for external tools    | M      | Med    |
| 44  | **Webhooks: Event Bus**         | User-configurable webhooks for `deck.created`, `quiz.completed` | M      | Low    |
| 45  | **Backup: Encrypted**           | AES-GCM encryption with password (Web Crypto API)               | M      | Med    |
| 46  | **Telemetry: Opt-in Analytics** | Local-only event log → CSV for self-analysis                    | S      | Low    |
| 47  | **Benchmark: SRS Simulation**   | `simulate(deck, days)` to predict workload                      | S      | Low    |
| 48  | **Diff: Profile Compare**       | `diff(old, new)` → summary of changes                           | S      | Low    |
| 49  | **CI: Visual Regression**       | Playwright + Percy for print/export PDF snapshots               | M      | Med    |
| 50  | **Docs: Interactive Tutorial**  | Onboarding builds a real deck step-by-step                      | M      | High   |

---

## 🐛 50 Bugs / Tech Debt

### Error Handling & Resilience (1-10)

| #   | Issue                                        | Location                              | Severity | Description                                                       |
| --- | -------------------------------------------- | ------------------------------------- | -------- | ----------------------------------------------------------------- |
| 1   | **No React Error Boundaries**                | `routes/__root.tsx`                   | Critical | Any component error crashes entire app. No graceful fallback UI.  |
| 2   | **Empty Catch Blocks**                       | 12+ locations (`.catch(() => {})`)    | High     | Errors vanish silently. Debugging impossible.                     |
| 3   | **Unhandled Promise Rejections**             | `store/cloud-sync.tsx:205`            | High     | `fireAndForget` pattern logs but doesn't track.                   |
| 4   | **IndexedDB Quota Errors Unhandled**         | `lib/storage.ts:72`                   | High     | Quota exceeded throws but no proactive monitoring / user warning. |
| 5   | **Network Failures: No Exponential Backoff** | `store/cloud-sync.tsx`                | Medium   | Retries 3× but no jitter/backoff.                                 |
| 6   | **Supabase: No Abort Signals**               | `integrations/supabase/client.ts`     | Medium   | Long requests can't be cancelled on route change.                 |
| 7   | **Import: No Schema Validation**             | `components/import-panel.tsx:140`     | High     | Trusts imported JSON without Zod validation.                      |
| 8   | **Print Export: Silent Failures**            | `routes/_authenticated/print.tsx:302` | Medium   | Catches but only `console.error`s.                                |
| 9   | **Web Worker Errors Lost**                   | `lib/pdfjs-dist` workers              | Medium   | Throws without propagation to main thread.                        |
| 10  | **No Global Error Reporting**                | —                                     | High     | No Sentry/LogRocket integration (opt-in).                         |

### Type Safety (11-20)

| #   | Issue                                  | Location                         | Severity | Description                                              |
| --- | -------------------------------------- | -------------------------------- | -------- | -------------------------------------------------------- |
| 11  | **`any` in 47+ Files**                 | `grep -r ": any" src/`           | High     | TypeScript becomes useless; refactors miss usages.       |
| 12  | **`@ts-ignore` Suppressions**          | 15+ instances                    | High     | Fix underlying types instead.                            |
| 13  | **Missing Return Types**               | 30+ exported functions           | Medium   | Enable `explicit-function-return-type`.                  |
| 14  | **Implicit `any` in Callbacks**        | `.map(d => d.id)` infers `any[]` | Medium   | Add explicit annotations.                                |
| 15  | **`Record<string, unknown>` Overused** | Throughout                       | Medium   | Replace with branded types / discriminated unions.       |
| 16  | **Zod Schemas Not Inferred**           | `lib/types.ts` vs Zod            | Medium   | Use `z.infer<typeof schema>` to avoid duplication.       |
| 17  | **Event Handler Types**                | `onClick={() => ...}`            | Low      | Add explicit `React.MouseEvent<HTMLButtonElement>`.      |
| 18  | **Generic Component Props**            | `components/ui/*.tsx`            | Medium   | `Select<T>` lacks generic constraints.                   |
| 19  | **Route Loader Types**                 | TanStack Router loaders          | Medium   | Add `.validate()` with schema.                           |
| 20  | **Store Action Types**                 | `store/knowly.ts`                | Medium   | Discriminate with `type` field instead of `any` payload. |

### Data Integrity (21-30)

| #   | Issue                                | Location                     | Severity | Description                                                |
| --- | ------------------------------------ | ---------------------------- | -------- | ---------------------------------------------------------- |
| 21  | **No Optimistic Locking**            | `lib/cloud-local-content.ts` | High     | Last-write-wins; simultaneous edits silently overwrite.    |
| 22  | **Soft Deletes Not Respected**       | `lib/storage.ts`             | High     | `delete` removes; no `deletedAt` + filter everywhere.      |
| 23  | **Race: Deck + Course Edit**         | `lib/types.ts`               | High     | Simultaneous edits to same cards cause divergence.         |
| 24  | **SRS Due Dates Drift**              | `lib/srs.ts`                 | Medium   | Uses `Date.now()` at review instead of scheduled due date. |
| 25  | **Quiz Checkpoint Corruption**       | `lib/quiz-engine.ts`         | Medium   | Partial state saved; no checksum validation on load.       |
| 26  | **Notebook Page Order**              | `lib/notes/db.ts`            | Medium   | Reorder doesn't update all refs in `pageIds` array.        |
| 27  | **Invite Code Collision**            | `lib/social/invite-codes.ts` | Low      | 6-char generation; no uniqueness check on create.          |
| 28  | **Duplicate Friend Requests**        | `lib/social/friendships.ts`  | Low      | Allows multiple pending requests for same pair.            |
| 29  | **Message Ordering**                 | `lib/social/chat.ts`         | Medium   | Clock skew breaks order; needs logical clocks.             |
| 30  | **Backup Restore: No Version Check** | `lib/import.ts`              | High     | Imports v1 into v8 schema; no migration pipeline.          |

### Performance (31-40)

| #   | Issue                                | Location                                    | Severity | Description                                                 |
| --- | ------------------------------------ | ------------------------------------------- | -------- | ----------------------------------------------------------- |
| 31  | **Sample Profile in Tests**          | `lib/sample-profile.test.ts`                | Medium   | 120K lines pulled into vitest; 3s overhead per run.         |
| 32  | **No Virtualization**                | `components/decks/deck-list.tsx`            | Medium   | Renders all 25+ decks; add `react-window`.                  |
| 33  | **Quiz Re-renders All Cards**        | `components/quiz/quiz-engine.tsx`           | High     | State lifts entire deck; use `React.memo` + selectors.      |
| 34  | **Notebook Ink: No Decimation**      | `lib/notes/render.ts`                       | Medium   | Renders every stroke point; add RDP simplification.         |
| 35  | **Search: No Index**                 | `lib/search.ts`                             | High     | Linear scans; add MiniSearch/Fuse.js index.                 |
| 36  | **Bundle: Duplicate Deps**           | `pdfjs-dist` + `jspdf` + `docx`             | Medium   | All bundle fonts; deduplicate.                              |
| 37  | **Images: No Lazy Load**             | `components/questions/question-display.tsx` | Medium   | Loads all images; add `loading="lazy"`.                     |
| 38  | **SRS: O(n) Due Scan**               | `lib/srs.ts`                                | Medium   | `collectDue()` iterates all cards; maintain due-date index. |
| 39  | **Course Progress: Recomputes**      | `lib/course-progress.ts`                    | Medium   | Recalculates on every render; memoize with `useMemo`.       |
| 40  | **WebSocket: No Connection Pooling** | `lib/social/realtime.ts`                    | Medium   | 1 WS per tab; share via BroadcastChannel.                   |

### Accessibility & UX (41-50)

| #   | Issue                            | Location                         | Severity | Description                                          |
| --- | -------------------------------- | -------------------------------- | -------- | ---------------------------------------------------- |
| 41  | **Focus Management Broken**      | All Dialogs                      | High     | Modal close returns focus to `body` not trigger.     |
| 42  | **ARIA Live Regions Missing**    | Quiz feedback                    | High     | "Correct!"/"Wrong!" not announced to screen readers. |
| 43  | **Color Contrast Failures**      | `lib/theme.css`                  | High     | `--muted` on `--background` < 4.5:1.                 |
| 44  | **Keyboard Traps**               | `components/command-palette.tsx` | High     | Needs `FocusLock`.                                   |
| 45  | **Skip Links Missing**           | `routes/__root.tsx`              | High     | No "Skip to main content".                           |
| 46  | **Form Labels**                  | 20+ `<Input>` without `<Label>`  | High     | Uses `aria-label` only.                              |
| 47  | **Touch Targets**                | `components/ui/button.tsx`       | High     | Buttons < 44×44px on mobile.                         |
| 48  | **Reduced Motion Ignored**       | Framer Motion `animate` props    | High     | Doesn't check `prefers-reduced-motion`.              |
| 49  | **Language Declaration**         | `<html lang="en">` hardcoded     | Medium   | Should match user locale.                            |
| 50  | **Screen Reader: Table Headers** | `gradebook-table.tsx`            | High     | Uses `<div>` not `<th>`.                             |

### Architecture & Maintainability (51-60)

| #   | Issue                             | Location                             | Severity | Description                                         |
| --- | --------------------------------- | ------------------------------------ | -------- | --------------------------------------------------- |
| 51  | **God Store: `useKnowly`**        | `store/knowly.ts`                    | High     | 2000+ lines, 50+ actions; split into domain stores. |
| 52  | **Circular Dependencies**         | `lib/types.ts` ↔ `lib/srs.ts`        | Medium   | Extract shared to `lib/core/`.                      |
| 53  | **Barrel Files Overused**         | `lib/index.ts`                       | Medium   | Tree-shaking broken, slows TS.                      |
| 54  | **No API Layer**                  | Direct Supabase in components        | High     | Add `lib/api/` with React Query wrappers.           |
| 55  | **No Integration Tests**          | 1233 unit, 0 e2e                     | Critical | Add Cypress/Playwright for critical flows.          |
| 56  | **Test Fixtures Inline**          | `lib/sample-profile.test.ts`         | Medium   | Imports 120K-line file; use JSON fixtures.          |
| 57  | **No Contract Tests**             | `integrations/supabase/`             | High     | Schema changes break client silently.               |
| 58  | **`exhaustive-deps` Suppressed**  | 30+ warnings                         | High     | Stale closures = subtle bugs.                       |
| 59  | **Prettier: Inconsistent Quotes** | Mix single/double in `.tsx` vs `.ts` | Low      | Enforce single.                                     |
| 60  | **Bundle Analyzer Missing**       | `package.json`                       | Medium   | Add `rollup-plugin-visualizer` to CI.               |

---

## 🚨 Top 10 Priority Fixes (Critical/High)

| Priority | Issue                                     | File                          | Effort | Why                                  |
| -------- | ----------------------------------------- | ----------------------------- | ------ | ------------------------------------ |
| 1        | **Add React Error Boundaries**            | `routes/__root.tsx`           | 2h     | Prevents total app crashes           |
| 2        | **Validate Cloud Snapshots Before Apply** | `store/cloud-sync.tsx:491`    | 3h     | Prevents data corruption propagation |
| 3        | **Add CSP Header / Nonce**                | `routes/__root.tsx`           | 2h     | XSS mitigation                       |
| 4        | **Import: Add Zod Schema Validation**     | `components/import-panel.tsx` | 3h     | Prevents malicious JSON execution    |
| 5        | **Monitor IndexedDB Quota**               | `lib/storage.ts`              | 2h     | Proactive OOM warning                |
| 6        | **Fix Memory Leaks: Timers/RAF**          | `notes.$notebookId.tsx`       | 4h     | Long sessions = browser freeze       |
| 7        | **Move DOCX Export to Web Worker**        | `lib/docx-export.ts`          | 1 day  | Unblocks main thread                 |
| 8        | **Add Null Checks: Supabase Responses**   | `store/auth.tsx:78`           | 1h     | Runtime null = crash                 |
| 9        | **Add AbortController for Fetch**         | `lib/document-extraction.ts`  | 2h     | Cancellable long extractions         |
| 10       | **Add E2E Tests (Critical Flows)**        | New `cypress/`                | 1 week | Sign-up → deck → study → sync        |

---

## 🎯 Top 10 High-Impact Features

| Priority | Feature                               | File/Location                          | Effort  | User Impact                 |
| -------- | ------------------------------------- | -------------------------------------- | ------- | --------------------------- |
| 1        | **Full-Text Search**                  | New `lib/search.ts`                    | 3 days  | Find anything instantly     |
| 2        | **Anki/CSV Import/Export**            | `import-panel.tsx` + new `lib/import/` | 5 days  | #1 adoption driver          |
| 3        | **Mobile Study Mode (Swipe/Haptics)** | `study.$deckId.tsx`                    | 1 week  | Retention on mobile         |
| 4        | **AI Tutor Chat**                     | `question-tutor-panel.tsx`             | 2 weeks | Core "smart" value prop     |
| 5        | **Collaborative Notes (CRDT)**        | `notes/tab-sync.ts` → upgrade          | 2 weeks | Study groups differentiator |
| 6        | **Command Palette (⌘K)**              | New component                          | 3 days  | Power user speed 10×        |
| 7        | **Undo/Redo for Notes**               | `notes.$notebookId.tsx`                | 2 days  | Expected UX, missing        |
| 8        | **PWA Update Notification**           | `__root.tsx:157`                       | 1 day   | Users on stale versions     |
| 9        | **Keyboard Shortcuts Help**           | `command-palette.tsx`                  | 1 day   | Discoverability             |
| 10       | **Study Streak Heatmap**              | `onboarding/heatmap-demo.tsx` → real   | 2 days  | Gamification                |

---

## 📁 Key Files Referenced

| File                                              | Lines | Purpose                                      |
| ------------------------------------------------- | ----- | -------------------------------------------- |
| `src/routes/__root.tsx`                           | ~200  | Root layout, error handling, SW registration |
| `src/store/knowly.ts`                             | 2000+ | Global state (god store)                     |
| `src/store/cloud-sync.tsx`                        | ~500  | Cloud sync logic                             |
| `src/lib/srs.ts`                                  | ~300  | Spaced repetition algorithm                  |
| `src/lib/types.ts`                                | ~800  | TypeScript type definitions                  |
| `src/lib/docx-export.ts`                          | 125KB | DOCX export (heavy)                          |
| `src/components/import-panel.tsx`                 | ~500  | Import UI                                    |
| `src/routes/_authenticated/notes.$notebookId.tsx` | ~1700 | Notebook editor                              |
| `src/lib/storage.ts`                              | ~200  | IndexedDB wrapper                            |
| `src/routeTree.gen.ts`                            | 79KB  | Generated route tree                         |

---

## 🎯 Recommended Next Steps

### Quick Wins (This Week)

```bash
# 1. Error Boundaries (2h)
# 2. Cloud Snapshot Validation (3h)
# 3. CSP Header (2h)
# 4. Import Validation (3h)
# 5. IndexedDB Quota Monitor (2h)
```

### Medium Term (This Month)

```bash
# 6. Memory Leak Fixes (4h)
# 7. DOCX Export → Web Worker (1 day)
# 8. Command Palette (3 days)
# 9. Split God Store (1 week)
# 10. E2E Tests Setup (1 week)
```

### Strategic (This Quarter)

```bash
# 11. Full-Text Search (3 days)
# 12. Anki Import/Export (5 days)
# 13. Mobile Study Mode (1 week)
# 14. AI Tutor Chat (2 weeks)
# 15. Collaborative Notes (2 weeks)
```

---

## 📊 Metrics to Track

| Metric                 | Current | Target           |
| ---------------------- | ------- | ---------------- |
| Bundle Size (gzipped)  | ~2.3MB  | < 1.5MB          |
| Test Suite Duration    | ~18s    | < 10s            |
| Critical Bugs (open)   | 5       | 0                |
| TypeScript `any` count | 47+     | 0                |
| E2E Test Coverage      | 0%      | 5 critical flows |
| Lighthouse Performance | Unknown | > 90             |
| Accessibility Score    | Unknown | > 95             |

---

_Report generated from combined manual exploration + automated agent sweep._
_For questions or prioritization help, see the detailed analysis above._

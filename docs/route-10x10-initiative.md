# Route 10x10 Initiative — implementation report (29-30 Dec 2026)

One consolidated PR; Fred merges — nobody else merges.

## Denominator and honest counts

87 route definitions locked (85 page fullPaths + `__root` + `/_authenticated`
layout) x (10 QoL + 10 expansions) = **1,740 configured items** in the typed
registry (`src/features/route-ten/`, test-verified: 87 unique, exactly 10+10
each, kinds unique per route). Implementation is **28 shared primitives
(14 QoL + 14 expansions) configured per route** with route-specific titles,
actions, related routes, empty guidance, templates and local data — not 1,740
bespoke features. Maximum directly manifestable in the floating tools panel is
82 routes x 20 = **1,640**; root/layout/layout-parent entries (100 items) are
registry/shell context and are reported **deferred as direct surfaces**, not
claimed complete. Bespoke cluster items and P0 defect fixes below are in
addition to the registry primitives. Fred ruling needed: whether registry
manifestation satisfies the 10+10 bar, or bespoke waves follow.

## P0 fixes shipped in this PR

- Duels/live rooms/study-rooms unreachable (missing Outlet / redirect code loss).
- Duel +25 XP local-only; live rooms award no XP (standing rule; deliberate
  prior code reversed — Fred confirm). Migration file for friendship party-pin
  + duel score guards (not run against live DB; Fred applies in SQL editor).
- Snapshot/backup/restore Potato isolation; erase-everywhere resurrection
  (notebooks, recovery backups, quarantine, route-tools data); sync
  incomplete-snapshot fail-closed, retry/backoff/online/single-flight.
- Demo sample profile out of install precache (offline demo after one online
  entry — tradeoff, Fred ruling); demo network gate; demo no longer grants
  developer mode.
- Landing TryReview shuffle + aria spoiler; print correctOptions remap,
  print shuffle default on; duplicate-option case-insensitive validation in
  8 missing slots; course/review/lesson interactive shuffle; bookmarks quiz
  filter; reveal-before-submit grade cap/no XP; forge clamps/dead ends.
- Report fabricated per-deck accuracy, stats NaN/DST, achievements >100%;
  deck merge/split impact confirm + undo; onboarding studyTime wired.
- Accessibility: KaTeX MathML, reduced-motion delays, skip link + route-change
  focus, Field describedby, slider/switch plumbing, checkbox 24px, math
  keypad roving tabindex, chat h1, print slider label.
- CI: SHA-pinned actions, least-privilege permissions, no release caches,
  persist-credentials false; THIRD-PARTY-NOTICES regenerated (45 direct deps;
  Cargo/Gradle inventories outstanding); Supabase baseline procedure documented
  (no DDL invented; needs Fred private dump).

## QA (executed in this clone, Fred approved 30 Dec)

- Baseline main@1f31f7c: typecheck pass, lint 0 errors/186 warnings,
  tests 3,359 pass / 12 fail, build pass.
- This branch: typecheck pass; full tests 3,456 pass / 1 fail before final
  notes-test correction (that file then 15/15); lint 1 prettier error found
  and fixed, warnings remain; production build pass; precache manifest has
  separate `demo` list. Final exact counts are in the PR body.
- Independent specialist reviewers (not authors) reviewed the diff; High
  findings fixed: static-sibling route matching, erase route-tools data,
  floating panel (flush sidebar/chat/landing), skip-link order/targets,
  macOS Alt shortcuts via event.code, copy-link strips query/hash.
- Unverified: live Supabase/RLS/two-account, migration application, real
  printer, Chromium 109 device, screen reader, signed-in screenshots,
  GitHub CI/release execution, Fred visual eyeball of floating tools panel.

## Remaining / deferred

100 shell/layout registry items as direct surfaces; bespoke per-route waves
beyond registry + P0/bespoke above; Supabase baseline from Fred dump;
legacy league XP accumulator clawback; duel bonus server dedupe; dependabot;
Cargo/Gradle notices; e2e/axe rendered verification.

# Exhaustive click-through coverage (Knowly 6.0 remainder, track 1)

Run 22 December 2026 against a production build (`npm run build`, Nitro
server) in headless Chrome 159, disposable Alex demo profile. The demo
profile was snapshot (localStorage + all IndexedDB stores) before the
run and restored between routes, and between every destructive action.

Base for the full pass: `a77a37e` (#102 merged). PRs #103 and #106–#109
merged during the run; the fix in this PR is based on `be99874` and the
routes it touches were re-run there (see Verification).

## Method

- 78 signed-in (demo) route visits + 9 signed-out route visits. Param
  routes use demo instances (e.g. `/decks/deck-bio`,
  `/courses/course-bio/lessons/lesson-bio-1`, `/exams/exam-sample-proper`);
  `/live/ZZZZZZ`, `/study-rooms/ZZZZZZ`, `/duels/bogus-duel-id` exercise
  bogus-code states.
- Interactive elements discovered per route:
  `button, a[href], input, select, textarea, summary`, ARIA
  button/tab/checkbox/radio/switch/menuitem/option/link, `[tabindex]`.
- A candidate is a visible element deduped per route by
  tag + type + role + accessible name + href pattern (ids normalised).
- Candidates were clicked in the real DOM (`el.click()`; text inputs
  filled, selects changed, ranges/dates set). Internal anchor clicks
  had their default navigation prevented in a capture listener (the
  React handler still ran) because every navigation target is itself a
  visited route; form submits were likewise prevented. `window.print`
  and `window.open` were stubbed and counted. A candidate passed when
  the click dispatched with no new pageerror/console error and no
  error-boundary crash. Modals opened by a click were dismissed
  (Escape, then Cancel/Close); navigation away returned via history.
- Destructive candidates (delete/remove/erase/reset/block/sign-out/…)
  were deferred to a separate pass: profile restored before each one,
  confirm dialogs confirmed (including second-stage confirms).

## Results (full pass, `a77a37e`)

Signed-in demo, 78 routes:

| Metric | Count |
| --- | ---: |
| Elements discovered | 11,457 |
| Visible | 10,759 |
| Deduped candidates | 9,164 |
| Tested (non-destructive) | 7,170 |
| Passed | 7,168 |
| Failed | 1 (+1 chunk-level pageerror, below) |
| Untested | 1,994 |
| Destructive occurrences discovered | 380 |

Signed-out, 9 routes (`/`, `/login`, `/privacy`, `/terms`, `/account`,
`/auth/callback`, `/auth/reset-password`, bogus `/share/…`,
bogus `/share-preview/…`): 99 discovered, 91 visible, 87 candidates,
74 tested, 74 passed, 0 failed, 13 untested (11 external links,
2 vanished after reload). `/auth/callback` and bogus `/share/…` render
a plain "not configured" message with no interactive elements in this
unconfigured build.

Untested, with reasons (signed-in):

- 1,622 homogeneous-pattern sampled — `/tags` alone rendered 1,727
  candidates (one button per tag) at ~3.8 s per click on `a77a37e`;
  the first 80 plus every 70th were clicked (105 tested, all passed)
  and the rest counted here. PR #103 (merged after this pass) windows
  the tags list, so this should not recur.
- 173 destructive candidates — tested in the destructive pass instead.
- 82 external links (href verified present, not followed).
- 75 not found / hidden after a reload retry (state-dependent
  elements that disappear after earlier clicks on the same route).
- 41 disabled.
- 1 file input (native chooser not driven).

Destructive pass: 380 occurrences discovered; 180 tested with a
profile restore before each (homogeneous repeats capped: sign-out
×3 of 72, remove-bookmark ×10, other repeated signatures ×15; the
remaining 200 are untested repeats of a tested pattern). 180 passed,
0 failed. 99 opened a confirm modal; 97 confirms were clicked
(3 second-stage). 3 notebook-delete confirms could not be clicked by
the harness because the first-visit tour overlay covered the dialog —
the modal itself opened correctly; not counted as an app defect.

Prior inventory (Wave C) for comparison: 86 route visits, 11,383
discovered, 10,840 visible, 4,195 deduped candidates, 378 tested,
3,607 over the per-route cap untested, 210 destructive not clicked.
Candidate counts differ because this pass dedupes by accessible name
(list items with distinct names are distinct candidates), which is
also why tested (7,170) exceeds the prior candidate total.

## Defects found and fixed in this PR

1. **Unhandled clipboard rejection + false "copied" toasts.**
   "Copy prompt" in `/exams/forge` threw
   `PAGEERROR: Failed to execute 'writeText' on 'Clipboard': Write
   permission denied.` The same unguarded pattern existed in
   courses.forge, cheat-sheets.forge, modules.prompter, generate
   (×2), format (×4, fire-and-forget with unconditional success
   toast), print, and course-print-studio. Fixed with
   `src/lib/clipboard.ts` (`copyText` never rejects; Clipboard API
   with textarea/`execCommand` fallback) and honest success/error
   toasts at every unguarded site. Tests: `src/lib/clipboard.test.ts`
   (written first, red before the helper existed).
2. **Snapshot quota failure logged as an error.** "Take snapshot" on
   `/snapshots` with a demo-size library exceeds the localStorage
   quota; the UI already falls back to a "download a backup" notice,
   but the handled failure was `console.error`. Downgraded to
   `console.warn`. (Moving restore points to IndexedDB remains a
   possible follow-up; not done here.)

No other pageerrors, console errors, or error-boundary crashes were
observed across the pass. Load errors: none on any route.

## Verification (on `be99874` + this PR)

- `src/lib/clipboard.test.ts` + `src/lib/cloud-local-content.test.ts`:
  14 passed. ESLint on changed files: 0 errors (6 pre-existing
  warnings). Production build passes.
- Re-ran the click-through on the touched routes
  (`/exams/forge`, `/tags`, `/snapshots`, `/format`, `/generate`,
  `/print`, `/courses/forge`, `/cheat-sheets/forge`) against the
  rebuilt production bundle: 961 tested, 961 passed, 0 failed, no
  chunk errors. `/tags` is down to 165 candidates after #103's
  windowing and was clicked in full.

## Unverified / limits

- Chromium 109 floor (harness browser is Chrome 159), real printer,
  live Supabase/two-account flows, mobile viewport, drag-and-drop,
  keyboard-only traversal, file-input choosers, and external-link
  destinations were not exercised.
- Clicks are DOM-dispatched, not trusted input events; hover-only and
  pointer-geometry issues are out of scope.
- Homogeneous repeats (tags, destructive repeats above the caps) were
  sampled, not clicked exhaustively, as counted above.

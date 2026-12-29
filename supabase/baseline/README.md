# Supabase baseline — scaffold notes (no DDL here yet)

This directory holds **one non-runnable scaffold**,
`00000000000000_baseline.SCAFFOLD.sql.txt`, and this README. There is
deliberately **no baseline migration** in the repo yet, and none may be
authored from guesswork: the live schema's column types, defaults, RLS policy
text, trigger bodies, grants, and realtime publication membership are not
provable from this repository. Invented DDL would either fail against the
live project (objects already exist) or silently create a divergent schema on
a fresh one. Full inventory and gap list:
[`../../docs/supabase-baseline-prep.md`](../../docs/supabase-baseline-prep.md)
and [`../../docs/supabase-schema-snapshot.md`](../../docs/supabase-schema-snapshot.md).

## Why a baseline is needed

- `supabase/migrations/` (9 migrations at the 29 Dec 2026 audit) creates only
  **3 of the 22 tables** the client uses (`share_links`, `user_app_state`,
  `user_app_state_chunks`). The other 19 tables, 18 client RPCs, the RLS
  helper functions, the public `knowly-images` bucket, `pg_trgm`, and the
  `supabase_realtime` publication entries exist only in loose, uncommitted
  SQL files that were applied manually (SQL editor) — and, unverified, on the
  live project. **The live database cannot be rebuilt from this repo alone.**
- Applied-state records contradict each other (at least one repo migration's
  header and the loose combined file disagree about whether the security
  fixes ran), so "which files ran, in what order" is itself unverified.

## ⚠️ Loose SQL warning

The loose `knowly-*.sql` files outside the repo are currently the de facto
schema definition. Until the baseline lands:

- **Do not re-run them** against the live project to "make sure" — several
  are not idempotent, at least one is a stale duplicate subset of another,
  and the combined file duplicates earlier waves with amendments. Re-running
  can fail halfway or quietly revert newer definitions.
- **Do not commit them as-is** as migrations: they carry no migration-history
  record, their order is documented only in headers, and committing them
  would make a fresh database diverge from live wherever live was later
  patched by hand.
- **Do not delete them yet either** — they are evidence for the dump-diff.
  Archive them (read-only, outside the repo) only after the baseline is
  verified, and record the archive location in the baseline PR.

## Dump-diff procedure (owner-run, private)

No agent runs this against the live project. Fred (the project owner) runs
step 1; everything after works from the private output.

1. **Dump (private, never committed).** From a linked checkout:
   `supabase db dump --schema-only -f ~/knowly-schema-private.sql`
   (add `--schema public,storage` if storage policies are omitted), plus the
   migration-history and catalog queries listed in
   `docs/supabase-baseline-prep.md` ("What Fred must run"). Keep the output
   outside the repo; never paste it into chat, an issue, or a PR.
2. **Diff against the scaffold.** Fill each numbered section of
   `00000000000000_baseline.SCAFFOLD.sql.txt` from the reviewed dump —
   extensions → tables → indexes → RLS helpers → policies → RPCs → triggers →
   buckets → publication. Every object in the dump is either (a) created by
   an existing repo migration, (b) added to the baseline, or (c) explicitly
   listed as legacy/unused with a reason. Legacy tables seen in the
   hand-maintained types (`decks`, `questions`, …) are dropped or kept only
   on dump evidence, never on guesswork.
3. **Resolve contradictions explicitly.** Where the dump disagrees with a
   repo migration or a loose file (e.g. the security-fixes applied-state),
   the dump wins for "what live is"; the discrepancy and its resolution are
   written into the baseline PR description.
4. **Verify on an empty scratch database.** Apply baseline + all repo
   migrations in filename order to a local PostgreSQL with Supabase stubs
   (`auth.users`, `auth.uid()`, `anon`/`authenticated`/`service_role` roles,
   `supabase_realtime` publication, minimal `storage` schema). Then apply
   the whole chain a second time from empty to prove reproducibility. Stub
   verification does **not** prove RLS-as-`authenticated`, PostgREST, storage
   API, or realtime behaviour — those stay unverified until run for real.
5. **Land it as a real migration.** Rename to a timestamped file in
   `supabase/migrations/`, review it like code (no secrets, no data rows, no
   project identifiers), and use `supabase migration repair` (owner-run) so
   the live project's migration history records the baseline as applied
   without re-running it against live objects that already exist.
6. **Regenerate types.** `supabase gen types` into
   `src/integrations/supabase/types.ts` in the same PR; do not hand-edit
   types to match a guess before this point.
7. **Archive the loose SQL.** Move the loose files to a dated, read-only
   archive outside the repo, note the location in the PR, and delete this
   scaffold + README section's "not yet" framing in the same change.

## Rules that do not change

- Never commit a raw dump, keys, connection strings, or new copies of the
  project reference.
- Never claim a migration was applied to production without evidence;
  scratch-DB verification is labelled as exactly that.
- Live two-account RLS/RPC behaviour stays **unverified** until actually run
  against the real project.

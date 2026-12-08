-- Lesson and cheat-sheet share links.
--
-- The original share_links table (20261124135100) checks resource_type
-- against only the five v1 types. Widen the check so "lesson" and
-- "cheat_sheet" links can be saved. The original CHECK is unnamed, so it
-- is dropped by lookup (its generated name is
-- share_links_resource_type_check) and re-added, named, with the two new
-- values. Until this migration is run, saving a lesson or cheat-sheet
-- link fails with a 23514 check violation, which the share dialog
-- surfaces as an error toast instead of crashing (see saveShareLink in
-- src/lib/share-links.ts).

do $$
declare
  constraint_name text;
begin
  -- The original CHECK is unnamed; Postgres auto-named it
  -- share_links_resource_type_check. Match by name, or by a definition
  -- mentioning resource_type — NOT by "resource_type in", because
  -- pg_get_constraintdef normalises IN (...) to = ANY (ARRAY[...]).
  select conname into constraint_name
  from pg_constraint
  where conrelid = 'public.share_links'::regclass
    and contype = 'c'
    and (
      conname = 'share_links_resource_type_check'
      or pg_get_constraintdef(oid) ilike '%resource_type%'
    );

  if constraint_name is not null then
    execute format('alter table public.share_links drop constraint %I', constraint_name);
  end if;
end $$;

alter table public.share_links
  add constraint share_links_resource_type_check
    check (
      resource_type in (
        'deck',
        'module',
        'course',
        'practice_quiz',
        'print_exam',
        'lesson',
        'cheat_sheet'
      )
    );

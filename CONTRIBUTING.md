# Contributing to Knowly

Knowly is a local-first study workspace built by Frederic Liam De Guzman
([@FrxdWasHere](https://github.com/FrxdWasHere)) for students. Issues and
pull requests are welcome.

## Ground rules

- **Knowly is free, with no monetization.** Do not add ads, analytics,
  telemetry, tracking, paid tiers, or third-party SDKs that phone home.
  New network calls need a clear user-facing reason and a Privacy Policy
  update in the same change.
- **Local-first stays.** The study features must keep working signed out
  and offline. Social features are opt-in and friends-only by design;
  do not widen who can see or contact whom without discussion first,
  especially because many users are minors.
- **No placeholder compliance.** Privacy, terms, and safety text must
  describe what the code actually does.

## Development

Requirements: Node 22+ (see `engines` in `package.json`).

```sh
npm install
npm run dev          # web dev server
npm run typecheck    # tsc --noEmit
npm test             # Vitest suite
npm run build        # production web build
npm run desktop:dev  # Tauri desktop shell (needs Rust + platform deps)
```

Copy `.env.example` patterns from the README if you need Supabase sync
locally; never commit real keys. The publishable (anon) key is the only
Supabase key that belongs in client configuration — never the
service-role key.

## Pull requests

1. Fork the repository and create a feature branch.
2. Keep changes focused; follow the existing TypeScript/React
   conventions and the design language in [DESIGN.md](DESIGN.md).
3. Run `npm run typecheck` and `npm test`; add tests for behaviour
   changes, especially around privacy, sync, and social safety.
4. Describe what changed, what you verified, and what you could not
   verify (for example, a real-printer or two-account live test).

Shared page headers must wrap actions below the title when space is
limited; action groups must never collapse the title column.

## License

Contributions are accepted under the project's license, CC BY-NC-SA 4.0
(see [LICENSE](LICENSE)). Note that this is a Creative Commons
non-commercial license, not an OSI-approved open-source license; by
contributing you agree your contribution is licensed the same way.

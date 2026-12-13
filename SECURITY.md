# Security policy

Knowly is maintained by Frederic Liam De Guzman
([@FrxdWasHere](https://github.com/FrxdWasHere)). Many of its users are
students, including minors, so reports about account safety, chat
safety, and data exposure are treated as urgent.

## Reporting a vulnerability

Please do **not** open a public issue with exploit details, other
users' data, or credentials.

1. Open a minimal issue at
   <https://github.com/FrxdWasHere/knowly/issues> saying you have a
   security report and how to reach you, **or** use GitHub's private
   vulnerability reporting for this repository if it is enabled
   (Security tab → "Report a vulnerability").
2. The maintainer will arrange a private channel for details.
3. Please include: what you found, how to reproduce it, and what data
   or accounts it affects. Do not access, modify, or download other
   users' data while testing; use your own accounts.

You should get an acknowledgement within a few days. There is no bug
bounty; Knowly is a free student project. Credit is given in the
release notes if you want it.

## Scope notes

- The client only ever holds the Supabase publishable (anon) key;
  row-level security is the access-control boundary. Reports that a
  policy or RPC lets one user read or change another's data are in
  scope and high priority.
- The demo profile is local sample data and must never touch the
  network; a demo path that reaches Supabase is a bug.
- Social safety (stranger contact, report handling, blocking) is in
  scope alongside classic vulnerabilities.

## Supported versions

Only the latest deployed web build and the latest GitHub release are
supported. Please update before reporting.

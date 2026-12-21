# chat-push — Fred-side setup (REQUIRED for closed-tab push)

The in-app code (subscription UI + this function + the `push_subscriptions`
table) is done, but closed-tab push does **nothing** until these four steps
are done. Nothing here can be generated from the repo alone — the VAPID
keys are secrets that must be created once and stored in two places.

## Step 1 — Generate VAPID keys (once, on any machine with Node)

```sh
npx web-push generate-vapid-keys
```

It prints two lines. Keep them private — the private key must never be
committed or pasted into chat:

```
Public Key:  B... (long base64url string)
Private Key: ...
```

## Step 2 — Set the Supabase secrets

In the Supabase Dashboard for the Knowly project → **Edge Functions →
Secrets** (or with the Supabase CLI: `supabase secrets set ...`), add:

| Secret                      | Value                                                                                                                                                                                                             |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VAPID_PUBLIC_KEY`          | the Public Key from step 1                                                                                                                                                                                        |
| `VAPID_PRIVATE_KEY`         | the Private Key from step 1                                                                                                                                                                                       |
| `VAPID_SUBJECT`             | `mailto:` + your email, e.g. `mailto:fred@example.com`                                                                                                                                                            |
| `SUPABASE_URL`              | already set by Supabase for functions                                                                                                                                                                             |
| `SUPABASE_SERVICE_ROLE_KEY` | already set by Supabase for functions                                                                                                                                                                             |
| `CHAT_PUSH_WEBHOOK_SECRET`  | a long random string you invent (e.g. from a password generator); step 5 sends it back. The function refuses every call without it (security fix SEC-02) — the anon key alone proves nothing because it is public |

## Step 3 — Give the app the public key (so browsers can subscribe)

The browser needs the **public** key at build time. Set it wherever the
app is built:

- Vercel (sols-knowly.vercel.app): Project → Settings → Environment
  Variables → add `VITE_VAPID_PUBLIC_KEY` = the Public Key from step 1,
  then redeploy.
- Local desktop build: put `VITE_VAPID_PUBLIC_KEY=<public key>` in
  `.env.local` and rebuild with `npm run desktop:build`.

Until this is set, Settings shows "Push isn't ready yet" and the toggle
stays disabled — that is the app telling the truth, not a bug.

## Step 4 — Deploy the function

```sh
supabase functions deploy chat-push
```

(from the repo root, with the Supabase CLI linked to the Knowly project).
This deploys `supabase/functions/chat-push/index.ts` with JWT verification
ON (the default) — the function only trusts the service-role key in its
own environment, never the caller.

## Step 5 — Wire the trigger (Database Webhook)

In the Supabase Dashboard → **Database → Webhooks** → **Create a new
webhook**:

- **Name:** `chat-push-on-message`
- **Table:** `chat_messages`
- **Events:** tick **Insert** only
- **Type:** HTTP Request
- **Method:** POST
- **URL:** `https://<your-project-ref>.supabase.co/functions/v1/chat-push`
- **HTTP Headers:** add two —
  `Authorization: Bearer <your anon / publishable key>` (passes the
  function's JWT verification) and
  `x-knowly-webhook-secret: <the CHAT_PUSH_WEBHOOK_SECRET from step 2>`
  (proves the call is really your webhook; the function rejects calls
  without it, and re-fetches the message row instead of trusting the
  payload)
- Leave the default timeout.

Every new message row now POSTs to the function, which fans out a Web
Push to each recipient's subscribed devices (muted threads are skipped
unless the message @mentions the recipient; dead subscriptions are
deleted automatically).

## How to test (two accounts)

1. Run the chat-features migration (section E) in the SQL editor.
2. Do steps 1–5 above.
3. Sign in as account A in one browser, account B in another. On B:
   Settings → Push notifications → turn it on (allow the permission).
4. Close B's tab completely. Send a message from A. B's OS should show
   a push notification. Clicking it opens Knowly's chat page.

## If push doesn't arrive

- Settings still says "Push isn't ready yet" → step 3 (public key) is
  missing from the build.
- The toggle subscribes but nothing arrives → check the webhook fired:
  Dashboard → Database → Webhooks → `chat-push-on-message` → recent
  deliveries; then Edge Functions → `chat-push` → Logs.
- Notifications arrive while the tab is open but not when closed →
  that is the old #82 OS notification, not push; check the webhook and
  the function logs, not the in-app toggle.

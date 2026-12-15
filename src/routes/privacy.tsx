import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/legal-page";
import { SITE_NAME, canonicalUrl, socialImageMeta } from "@/lib/site-metadata";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — Knowly" },
      {
        name: "description",
        content:
          "Learn how Knowly handles local study data, account details, cloud sync, social features, and resources you choose to share.",
      },
      { property: "og:title", content: "Privacy Policy — Knowly" },
      {
        property: "og:description",
        content:
          "How Knowly handles local study data, account details, cloud sync, social features, and resources you choose to share.",
      },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:url", content: canonicalUrl("/privacy") },
      { name: "twitter:card", content: "summary_large_image" },
      ...socialImageMeta(),
    ],
    links: [{ rel: "canonical", href: canonicalUrl("/privacy") }],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <LegalPage
      eyebrow="How your information is handled"
      title="Privacy policy"
      effectiveDate="December 13, 2026"
      intro="This policy applies to the Knowly app, its online accounts, optional cloud sync, social features, and sharing features. Knowly is local-first: your study library can stay on your device, and signing in enables a private cloud copy plus social features with friends. Knowly has no ads, no product analytics, and no tracking cookies, and it never sells personal information."
    >
      <section>
        <h2>1. Who operates Knowly?</h2>
        <p>
          Knowly is developed and operated by Frederic Liam De Guzman (“Knowly,” “we,” “us,” or
          “our”). For privacy questions or requests, open an issue on the project’s public
          repository at{" "}
          <a
            href="https://github.com/FrxdWasHere/knowly/issues"
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-primary underline decoration-primary/40 underline-offset-4 transition-paper hover:text-primary-hover hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            github.com/FrxdWasHere/knowly/issues
          </a>
          . Do not post passwords, private messages, or other sensitive personal information in a
          public issue; say that you have a privacy request and the operator will arrange a private
          channel.
        </p>
      </section>
      <section>
        <h2>2. Information stored on your device</h2>
        <p>
          Knowly stores the information needed to run your study space, including decks and
          questions, courses and modules, notes and notebook pages, bookmarks, quiz results, study
          history, progress, settings, and profile preferences. Depending on the features you use,
          this may also include avatar or wallpaper images. App data is stored in your browser or
          app storage, including IndexedDB and local storage.
        </p>
        <p>
          This local information stays on the device unless you sign in and sync it, use a social
          feature, create a share link, or otherwise choose to send it to an online service.
          Clearing the app or browser storage removes the local copy, but does not remove a copy
          already synced to your account or included in a share link.
        </p>
        <p>
          The signed-out demo profile (“Alex”) is sample data stored only on your device. It does
          not connect to the internet, and its friends, chats, and standings are not real people.
        </p>
      </section>
      <section>
        <h2>3. Accounts and cloud sync</h2>
        <p>
          You can use Knowly locally without an online account; the study features work signed out.
          If you create or sign in to an account with your email address, Supabase Auth processes
          the account details needed to authenticate you, such as your email address and account
          identifier. Depending on your account settings, it may also process email-confirmation and
          password-reset requests. Those are the only emails Knowly sends; there is no newsletter or
          marketing email.
        </p>
        <p>
          When signed in, Knowly syncs a copy of your study library and notebook data to the
          configured Supabase project. This can include decks, questions, courses, modules,
          progress, study history, settings, profile images, wallpaper data, notebook pages, saved
          restore points, and the extra text pages used in module print layouts. Shared resources
          are stored separately as share links. The database uses row-level security so an account
          can access its own app-state record. Sync is not end-to-end encrypted by Knowly; do not
          sync information you are not comfortable storing with the service provider.
        </p>
        <p>
          Signing out stops syncing on that device but does not delete your account or the cloud
          copy. The Account page lets you export the local and cloud copies and choose which one to
          restore, erase the cloud library copy, and delete your account (see section 8).
        </p>
      </section>
      <section>
        <h2>4. Social features</h2>
        <p>
          Social features only work with an account, and only with people you connect with. There is
          no public directory of users: friends are found by exact username or invite code. Direct
          messages are friends-only, and group chats can only include the creator’s friends.
        </p>
        <p>
          Your social profile is stored on Supabase and shown to your friends (and, in limited form,
          to someone looking up your exact username or holding a pending friend request). It can
          include your username, display name, avatar, bio and profile customization, grade level
          and school if you entered them, XP totals, and streaks. Grade level and school are
          optional; leave them blank if you do not want friends to see them.
        </p>
        <p>
          Chat messages, attachments (images, files, and voice notes), reactions, pins, and edit
          history are stored on Supabase so the conversation can sync between participants. Messages
          you delete for everyone are removed from the conversation. Deleting a message deletes its
          attachment file first and keeps the message if that cleanup fails, so you can retry;
          copies other participants already downloaded are outside Knowly’s control. New chat
          attachments are stored in a private storage bucket: only members of that conversation can
          open them, through short-lived signed links the app requests when you view the message.
          Attachments sent before that private storage existed may still sit in the older public
          bucket, where anyone with the file’s URL can fetch it, until the message is deleted.
          Profile banners and group icons are different — they sit in a public bucket so they can be
          shown wherever your profile or group appears, and anyone who has those image URLs can
          fetch them, so do not use a banner or icon you need to keep secret. If you report a
          message or user, the report (including the reported content reference and your chosen
          reason) is stored for the operator to review.
        </p>
        <p>
          While chat is open, Knowly broadcasts live presence (online/offline) and typing indicators
          to the relevant friends through Supabase Realtime; these are not stored in a database
          table. Opening a thread sends a read receipt (“Seen”) to the other participants. Study
          milestones (quiz results, streak milestones, level-ups, duel and room results) can appear
          in your friends’ activity feed, and your weekly XP total appears in friends’ league
          standings. Each of these — presence, typing, read receipts, activity sharing, and leagues
          — can be turned off in Settings → Privacy.
        </p>
        <p>
          Study rooms and live rooms show participants’ display names and what they are studying to
          others in the room. Open study rooms can be browsed and joined by any signed-in user, so
          treat room titles and status text as visible to other Knowly users, and do not put
          personal information in them. Decks you publish to the public library are visible to
          signed-in users until you unpublish them.
        </p>
        <p>
          If you turn on chat push notifications, your browser’s push subscription (an endpoint and
          encryption keys issued by your browser vendor’s push service) is stored so notifications
          can be delivered when the tab is closed. Notification permission is only requested when
          you turn the setting on.
        </p>
      </section>
      <section>
        <h2>5. Resources you choose to share</h2>
        <p>
          If you create a share link, Knowly sends a snapshot of the selected deck, course, module,
          practice quiz, or print exam to Supabase, together with its title, access setting, and any
          invited email addresses. “Anyone with the link” allows anyone who has the link to view
          that snapshot. Restricted links are limited to signed-in accounts with a confirmed email
          address on the invite list. Share links remain available until you remove them or the
          associated account is deleted. Anyone who has already viewed or copied shared material may
          keep their own copy.
        </p>
      </section>
      <section>
        <h2>6. AI tools and other services</h2>
        <p>
          Knowly does not send your study materials to an AI provider. Prompt Forge creates text for
          you to copy; if you paste that text or your study materials into a third-party AI service,
          that provider handles the information under its own terms and privacy policy.
        </p>
        <p>
          Two optional chat features contact third parties only when you use them. GIF search sends
          your search words to Tenor (a Google service) and loads the GIFs you pick from Tenor’s
          servers. Link previews send the pasted URL to Knowly’s preview service, which fetches that
          page’s title, description, and image so the preview card can render; the site you linked
          can see that request.
        </p>
      </section>
      <section>
        <h2>7. Service providers, cookies, and technical data</h2>
        <p>
          Supabase provides account authentication, database, file storage, realtime messaging, and
          share-link delivery. Review its{" "}
          <a
            href="https://supabase.com/privacy"
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-primary underline decoration-primary/40 underline-offset-4 transition-paper hover:text-primary-hover hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Privacy Policy
          </a>{" "}
          for its data practices. The website is hosted by Vercel, which serves the app files and
          may create technical request, security, or error logs (such as IP address and browser
          type) to operate the service. These providers process data under their own privacy terms
          and may process it in locations outside your country.
        </p>
        <p>
          Knowly itself sets no cookies. It uses browser storage (local storage and IndexedDB) for
          your library, preferences, privacy choices, and — when signed in — your session token. A
          service worker caches app files so Knowly works offline; it does not cache sign-in,
          account, or share pages. None of this storage is used for advertising or cross-site
          tracking, which is why Knowly shows no cookie-consent banner: there is nothing
          non-essential to consent to. We do not run product analytics in the app.
        </p>
      </section>
      <section>
        <h2>8. Retention, export, and deletion</h2>
        <p>
          Local data remains on your device until you remove it in Knowly or clear the app or
          browser storage. Cloud data, social data, and share-link snapshots remain until you delete
          them or delete your account. Signing out alone does not delete either. A full JSON backup
          export lets you keep a copy of your library; copies you download are under your control.
        </p>
        <p>
          You can delete your account from the Account page. Deleting your account removes your
          sign-in, synced library, profile, friendships, chat memberships and messages you sent,
          activity events, league entries, published decks, share links, and push subscriptions from
          Knowly’s database. It cannot recall copies other people already made, messages quoted or
          forwarded by others, or data in provider backups and logs, which expire on the providers’
          schedules. If account deletion is unavailable in the app for any reason, contact the
          operator (section 1) to request it.
        </p>
      </section>
      <section>
        <h2>9. Your choices and privacy rights</h2>
        <p>
          You can edit or remove study content in Knowly, export your library, control social
          signals in Settings → Privacy, block or report other users, and clear local app data
          through your browser or device storage controls. You may also request access to,
          correction of, or deletion of account information, subject to applicable law and
          legitimate retention requirements. Send requests to the contact in section 1. You can
          withdraw from cloud sync by signing out; to remove the cloud copy, erase it or delete your
          account.
        </p>
      </section>
      <section>
        <h2>10. Security and children’s privacy</h2>
        <p>
          We use account access controls, including Supabase row-level security, to protect cloud
          records. No storage or transmission method is completely secure, so keep backups of
          important work and do not share links to material you want to keep private.
        </p>
        <p>
          Knowly is a study tool built for students. It is not directed to children under 13, and
          accounts require confirming at sign-up that you are at least 13 or have a parent or
          guardian’s permission. If you are under the age of majority where you live, use the social
          features only with a parent or guardian’s permission, keep personal details (school,
          grade, photos) out of your profile unless they agree, and use blocking and reporting if
          anyone makes you uncomfortable. If you believe a child under 13 has provided account
          information, contact the operator (section 1) so it can be reviewed and removed as
          required by law.
        </p>
      </section>
      <section>
        <h2>11. Changes to this policy</h2>
        <p>
          We may update this policy when the service or its data practices change. Material changes
          will be reflected here with a new effective date. The current version applies from the
          date shown above.
        </p>
      </section>
    </LegalPage>
  );
}

/**
 * Chat presence UI (Knowly chat features, theme A).
 *
 * Props-only components — no effects, no data access — so they render
 * with react-dom/server's renderToStaticMarkup in tests, like
 * `chat-view.tsx`. The route owns the Realtime subscription
 * (`subscribeToChatPresence` in `chat-presence.ts`) and passes the
 * derived state down.
 *
 * Degradation: when presence data is unavailable, the route passes
 * `status="unknown"` (or omits the dot entirely) and an empty typing
 * list — the member list and message list then look exactly like v1.
 */
import { formatTypingLabel } from "@/lib/social/chat-presence";
import { deliveryLabel, deliveryTitle, type DeliveryState } from "@/lib/social/chat-receipts";
import { StatusDot } from "@astryxdesign/core/StatusDot";

import { cn } from "@/lib/utils";

/** Presence of one member: "online" (tracked now), "offline" (known
 * member, not tracked), "unknown" (no presence data — render nothing). */
export type PresenceStatus = "online" | "offline" | "unknown";

/**
 * The Discord-style status dot that sits on a member's avatar.
 * Renders nothing for "unknown" — no presence data means no dot, not a
 * grey dot pretending the person is offline.
 */
export function PresenceDot({
  status,
  lastSeen,
  className,
}: {
  status: PresenceStatus;
  /** e.g. "last seen 2h ago" — shown as the dot's tooltip for offline members. */
  lastSeen?: string | null;
  className?: string;
}) {
  if (status === "unknown") return null;
  const online = status === "online";
  return (
    <StatusDot
      variant={online ? "success" : "neutral"}
      label={online ? "Online" : (lastSeen ?? "Offline")}
      tooltip={online ? "Online" : (lastSeen ?? "Offline")}
      className={cn(
        "pointer-events-none absolute bottom-0 right-0 size-3 rounded-full ring-2 ring-surface",
        online ? "bg-success" : "bg-muted-foreground/50",
        className,
      )}
    />
  );
}

/**
 * "Alex is typing…" under the message list, with three bouncing dots.
 * Renders nothing when nobody is typing. `typingNames` are display
 * names in a stable order (see `formatTypingLabel`).
 */
export function TypingIndicator({
  typingNames,
  className,
}: {
  typingNames: string[];
  className?: string;
}) {
  const label = formatTypingLabel(typingNames);
  if (!label) return null;
  return (
    <p aria-live="polite" className={cn("flex shrink-0 px-5 py-2 sm:px-6", className)}>
      <span className="inline-flex items-center gap-2 rounded-full rounded-bl-md border border-accent/30 bg-accent/10 px-3.5 py-2 text-xs font-medium text-accent shadow-sheet">
        <span className="flex items-center gap-1" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="size-1.5 rounded-full bg-accent motion-safe:animate-bounce"
              style={{ animationDelay: `${i * 150}ms` }}
            />
          ))}
        </span>
        {label}
      </span>
    </p>
  );
}

/**
 * Delivery state under MY latest message (Discord-style, subtle):
 * "Sent" / "Delivered" / "Read", with a tooltip naming the readers.
 * Renders nothing when `state` is null (other people's messages, or a
 * message with no receipt to show). The route renders this only on the
 * last message in my latest run — never on anyone else's messages.
 */
export function DeliveryReceipt({
  state,
  readerNames = [],
  className,
}: {
  state: DeliveryState | null;
  /** Display names of the members who read the message (for the tooltip). */
  readerNames?: string[];
  className?: string;
}) {
  if (!state) return null;
  return (
    <p
      title={deliveryTitle(state, readerNames)}
      className={cn("text-[11px] leading-4 text-muted-foreground", className)}
    >
      {deliveryLabel(state)}
    </p>
  );
}

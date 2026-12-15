/**
 * Discord-style notification badge: a red circle with the real count in
 * white, at the corner of a nav row or section title. Used for pending
 * friend requests (the count is the real length of the incoming list —
 * never invented, never counted from outgoing requests). Renders nothing
 * at zero — no badge means nothing needs you. The chat "New" pill is a
 * different signal (unread, boolean, primary colour) and keeps its own
 * look; this one is only for counts that need your action.
 */
export function NotificationBadge({
  count,
  label,
}: {
  count: number;
  /** Accessible label, e.g. "3 pending friend requests". */
  label: string;
}) {
  if (count <= 0) return null;
  return (
    <span
      className="inline-grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-destructive px-1.5 ring-2 ring-surface text-[10px] font-bold tabular-nums text-destructive-foreground"
      aria-label={label}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

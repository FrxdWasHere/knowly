/**
 * Study rooms hub (Knowly 5.2.3) — REDIRECT.
 *
 * Study rooms merged into the chat page: the rooms hub (rooms list,
 * create, join) lives inside /chat now. This route stays so existing
 * links and bookmarks keep working — it redirects into the merged
 * view with ?rooms=true, which opens the hub in the chat's main pane.
 */
import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/study-rooms")({
  beforeLoad: () => {
    throw redirect({ to: "/chat", search: { room: undefined, rooms: true } });
  },
});

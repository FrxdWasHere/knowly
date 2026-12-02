/**
 * Study room deep link (Knowly 5.2.3) — REDIRECT.
 *
 * Rooms merged into chat: a shared room link (/study-rooms/ABC123)
 * redirects into /chat?room=ABC123, which opens that room inside the
 * chat's main pane (presence, member list, focus timer preserved).
 */
import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/study-rooms/$code")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/chat", search: { room: params.code, rooms: undefined } });
  },
});

/**
 * Study rooms hub (Knowly 5.2.3) — REDIRECT.
 *
 * Study rooms merged into the chat page: the rooms hub (rooms list,
 * create, join) lives inside /chat now. This route stays so existing
 * links and bookmarks keep working — it redirects into the merged
 * view with ?rooms=true, which opens the hub in the chat's main pane.
 *
 * R-2: this parent must NOT redirect unconditionally. beforeLoad runs
 * root-to-leaf, so an unconditional throw here pre-empts the child
 * /study-rooms/$code redirect and every shared room link lost its code,
 * landing on the hub. Only the bare /study-rooms path redirects here;
 * a /study-rooms/<code> path falls through to the child, which
 * redirects to /chat?room=<code>.
 */
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/study-rooms")({
  beforeLoad: ({ location }) => {
    const pathname = location.pathname.replace(/\/+$/, "") || "/";
    // Router matching is case-insensitive, so /Study-Rooms lands here
    // too; a case-sensitive compare skipped the redirect and rendered
    // an empty outlet (CodeRabbit PR #127). Child codes keep their case:
    // only the bare base path matches, whatever its casing.
    if (pathname.toLowerCase() === "/study-rooms") {
      throw redirect({ to: "/chat", search: { room: undefined, rooms: true } });
    }
  },
  // Child (/study-rooms/$code) mounts here long enough for its
  // beforeLoad redirect to fire; the bare path never renders (above).
  component: () => <Outlet />,
});

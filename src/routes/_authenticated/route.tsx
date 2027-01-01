import { createFileRoute, Outlet } from "@tanstack/react-router";
import { NOINDEX_META } from "@/lib/site-metadata";
import { RouteTenBar } from "@/features/route-ten/RouteTenBar";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  // The whole app subtree is a personal study space: keep it out of
  // search indexes (robots.txt disallows the same paths).
  head: () => ({ meta: [NOINDEX_META] }),
  component: () => (
    <>
      {/* Route 10x10 bar for app routes (public routes mount theirs
          in the root route; scope keeps exactly one visible). */}
      <RouteTenBar scope="app" />
      <Outlet />
    </>
  ),
});

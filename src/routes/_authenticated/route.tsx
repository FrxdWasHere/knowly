import { createFileRoute, Outlet } from "@tanstack/react-router";
import { NOINDEX_META } from "@/lib/site-metadata";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  // The whole app subtree is a personal study space: keep it out of
  // search indexes (robots.txt disallows the same paths).
  head: () => ({ meta: [NOINDEX_META] }),
  component: () => <Outlet />,
});

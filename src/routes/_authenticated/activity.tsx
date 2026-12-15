import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { isSocialConfigured } from "@/lib/social/social-client";
import { deleteActivityEvent, getFriendsFeed, type FeedItem } from "@/lib/social/activity";
import { FeedList } from "@/components/social/activity-feed";

export const Route = createFileRoute("/_authenticated/activity")({
  head: () => ({
    meta: [
      { title: "Activity — What Friends Studied | Knowly" },
      {
        name: "description",
        content:
          "Friends-only activity feed, generated from study: quizzes, decks, duels. No posts to write.",
      },
      { property: "og:title", content: "Activity — Knowly" },
    ],
  }),
  component: () => (
    <AppPage>
      <ActivityPage />
    </AppPage>
  ),
});

const PAGE_SIZE = 50;

function ActivityPage() {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [status, setStatus] = useState<
    "loading" | "unavailable" | "signed-out" | "error" | "ready"
  >("loading");
  const [message, setMessage] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const loadFirst = async () => {
    if (!isSocialConfigured()) {
      setStatus("unavailable");
      return;
    }
    setStatus("loading");
    const result = await getFriendsFeed(PAGE_SIZE);
    if (!result.ok) {
      if (result.error === "signed-out") {
        setStatus("signed-out");
        return;
      }
      setStatus("error");
      setMessage(result.message);
      return;
    }
    setItems(result.data);
    setHasMore(result.data.length === PAGE_SIZE);
    setStatus("ready");
  };

  useEffect(() => {
    void loadFirst();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadMore = async () => {
    const last = items[items.length - 1];
    if (!last || loadingMore) return;
    setLoadingMore(true);
    try {
      const result = await getFriendsFeed(PAGE_SIZE, last.event.created_at);
      if (result.ok) {
        setItems((current) => [...current, ...result.data]);
        setHasMore(result.data.length === PAGE_SIZE);
      } else {
        toast.error("Could not load more activity.", { description: result.message });
      }
    } finally {
      setLoadingMore(false);
    }
  };

  const remove = async (eventId: string) => {
    const result = await deleteActivityEvent(eventId);
    if (!result.ok) {
      toast.error("Could not delete that entry.", { description: result.message });
      return;
    }
    setItems((current) => current.filter((item) => item.event.id !== eventId));
    toast.success("Activity entry deleted.");
  };

  return (
    <div>
      <PageHeader
        eyebrow="Social"
        title="Activity"
        description="What your friends studied — generated from quizzes, decks and duels. Friends only, no posts to write."
      />
      {status === "loading" && (
        <div className="panel max-w-3xl space-y-3 p-6" role="status">
          <div className="skeleton h-4 w-2/5" aria-hidden />
          <div className="skeleton h-4 w-3/5" aria-hidden />
          <p className="text-sm text-muted-foreground">Loading your friends' activity…</p>
        </div>
      )}
      {status === "unavailable" && (
        <p className="empty-state max-w-3xl text-sm leading-6">
          The activity feed needs Knowly's online features, which aren't configured in this install
          yet.
        </p>
      )}
      {status === "signed-out" && (
        <p className="panel max-w-3xl p-6 text-sm leading-6 text-muted-foreground">
          <Link to="/login" className="font-medium text-primary underline-offset-4 hover:underline">
            Sign in
          </Link>{" "}
          to see your friends' activity.
        </p>
      )}
      {status === "error" && (
        <div>
          <p className="text-sm text-muted-foreground">{message}</p>
          <Button className="mt-4" variant="outline" onClick={() => void loadFirst()}>
            Try again
          </Button>
        </div>
      )}
      {status === "ready" && (
        <div className="max-w-3xl">
          <FeedList
            items={items}
            onDelete={(id) => void remove(id)}
            onLoadMore={() => void loadMore()}
            hasMore={hasMore}
            loadingMore={loadingMore}
          />
        </div>
      )}
    </div>
  );
}

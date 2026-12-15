import { createFileRoute, Link } from "@tanstack/react-router";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NOINDEX_META } from "@/lib/site-metadata";
import { SharedResourceView } from "@/components/share/shared-resource-view";
import { clearDevSharePreview, getDevSharePreview } from "@/lib/dev-share-preview";

export const Route = createFileRoute("/share-preview/$previewId")({
  head: () => ({
    meta: [
      { title: "Share preview — Knowly" },
      {
        name: "description",
        content: "Preview how a resource appears to someone viewing its share link.",
      },
      NOINDEX_META,
    ],
  }),
  component: SharePreviewPage,
});

function SharePreviewPage() {
  const { previewId } = Route.useParams();
  const resource = getDevSharePreview(previewId);

  if (resource) {
    return (
      <SharedResourceView
        resource={resource}
        shareId={previewId}
        previewMode
        onExitPreview={() => {
          clearDevSharePreview(previewId);
          window.history.back();
        }}
      />
    );
  }

  return (
    <main className="relative grid min-h-screen place-items-center bg-background px-5 py-10">
      <div aria-hidden className="dot-grid-soft pointer-events-none absolute inset-0" />
      <section className="panel anim-fade-up relative w-full max-w-md p-8 text-center shadow-float sm:p-10">
        <p className="eyebrow">Share preview</p>
        <div className="icon-tile mx-auto mt-5 size-14 bg-primary/10 text-primary">
          <BookOpen className="size-5" />
        </div>
        <h1 className="mt-5 font-display text-2xl font-bold tracking-tight">
          This preview has expired
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Share previews only live in this development session. Reopen the content and start a new
          preview.
        </p>
        <Button asChild size="lg" className="press mt-6">
          <Link to="/dashboard">Back to Knowly</Link>
        </Button>
      </section>
    </main>
  );
}

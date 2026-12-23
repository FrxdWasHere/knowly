import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { CopyrightNotice } from "@/components/copyright-notice";
import { CONTACT_ISSUES_URL } from "@/lib/site-metadata";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Legal pages in the Bound Edition: floating sheet header, one calm
 * sheet for the document, hairlines instead of ink rules. */
export function LegalPage({
  eyebrow,
  title,
  intro,
  effectiveDate = "November 25, 2026",
  children,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  effectiveDate?: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();

  const goBack = () => {
    if (window.history.length > 1) {
      window.history.back();
      return;
    }

    void navigate({ to: "/dashboard" });
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-3 z-40 px-3 sm:px-5">
        <div className="panel mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
          <Link
            to="/"
            aria-label="Knowly home"
            className={`flex min-h-11 min-w-0 items-center gap-2.5 rounded-full pr-1 font-display text-lg font-bold tracking-tight ${FOCUS_RING}`}
          >
            <span className="icon-tile size-10 shrink-0 bg-primary/10">
              <Logo className="size-6" alt="" />
            </span>
            Knowly
          </Link>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button type="button" variant="ghost" onClick={goBack} className="press">
              <ArrowLeft /> Back
            </Button>
            <Button asChild variant="outline" className="press">
              <Link to="/dashboard">Open Knowly</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-8 sm:py-20">
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="mt-4 font-display text-4xl font-bold leading-[1.05] tracking-[-0.03em] sm:text-6xl">
          {title}
        </h1>
        <p className="mt-6 max-w-[65ch] text-lg leading-8 text-muted-foreground">{intro}</p>
        <p className="chip mt-6">Effective {effectiveDate}</p>
        <div className="legal-copy panel mt-12 space-y-12 px-4 py-8 sm:px-10 sm:py-12">
          {children}
        </div>
      </main>

      <footer className="border-t border-border py-10">
        <div className="mx-auto max-w-3xl px-5 sm:px-8">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
            <Link
              to="/privacy"
              className={`inline-flex min-h-11 items-center rounded-full px-3 text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground ${FOCUS_RING}`}
            >
              Privacy
            </Link>
            <Link
              to="/terms"
              className={`inline-flex min-h-11 items-center rounded-full px-3 text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground ${FOCUS_RING}`}
            >
              Terms
            </Link>
            <a
              href={CONTACT_ISSUES_URL}
              target="_blank"
              rel="noreferrer"
              aria-label="Contact / report an issue (opens in a new tab)"
              className={`inline-flex min-h-11 items-center rounded-full px-3 text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground ${FOCUS_RING}`}
            >
              Contact / report an issue
            </a>
          </div>
          <CopyrightNotice className="mt-4 text-sm text-muted-foreground" />
          <div className="mt-8 border-t border-border pt-6 text-center text-xs leading-relaxed text-muted-foreground">
            <p>
              Made with love by Frederic Liam De Guzman, for the kind students of the School of Our
              Lady of La Salette.
            </p>
            <p className="mt-1">To God be all the glory! 🙏</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

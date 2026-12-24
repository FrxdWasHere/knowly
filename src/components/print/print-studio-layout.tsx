import type { ReactNode } from "react";
import { FileText } from "lucide-react";

export function PrintStudioNavigation({ children }: { children: ReactNode }) {
  return (
    <header className="print-hide mb-6 space-y-4">
      <section className="flex flex-wrap items-center gap-3">
        <FileText className="size-6 text-primary" aria-hidden />
        <p className="font-display text-2xl font-semibold tracking-tight text-foreground">
          Print Studio
        </p>
      </section>
      <nav
        aria-label="Print studios"
        className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface p-1.5 sm:grid-cols-3 xl:grid-cols-6"
      >
        {children}
      </nav>
    </header>
  );
}

export function PrintStudioHeader({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="print-hide mb-6 space-y-3">
      <section className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          {title}
        </h1>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">{description}</p>
      </section>
      {action && (
        <section aria-label="Document actions" className="flex flex-wrap items-center gap-2">
          {action}
        </section>
      )}
    </header>
  );
}

export function PrintStudioWorkspace({ children }: { children: ReactNode }) {
  return (
    <section
      aria-label="Document workspace"
      className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)] print:block"
    >
      {children}
    </section>
  );
}

export function PrintStudioSettings({ children }: { children: ReactNode }) {
  return (
    <aside
      aria-label="Document settings"
      className="min-w-0 space-y-4 self-start print-hide lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:pr-1"
    >
      {children}
    </aside>
  );
}

export function PrintStudioSection({ children, label }: { children: ReactNode; label: string }) {
  return (
    <section aria-label={label} className="panel min-w-0 space-y-4 p-5">
      {children}
    </section>
  );
}

export function PrintStudioPreview({
  detail,
  toolbar,
  children,
}: {
  detail?: ReactNode;
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label="Live document preview"
      className="min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:pr-1 print:static print:max-h-none print:overflow-visible print:pr-0"
    >
      <header className="print-hide mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <section>
          <h2 className="font-display text-base font-semibold text-foreground">Live preview</h2>
          {detail && <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>}
        </section>
        {toolbar}
      </header>
      {children}
    </section>
  );
}

export function PrintStudioPreviewFrame({ children }: { children: ReactNode }) {
  return (
    <section className="preview-stage min-w-0 rounded-2xl border border-border bg-surface-2/50 p-4 sm:p-6 print:border-0 print:bg-white print:p-0">
      {children}
    </section>
  );
}

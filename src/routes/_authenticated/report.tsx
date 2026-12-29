import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { FileBarChart, Printer } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { PopoutButton } from "@/components/popout-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useKnowly } from "@/store/knowly";
import { dayKey } from "@/lib/answers";
import { parseReportRange, summarizeReport } from "@/lib/progress-report";

export const Route = createFileRoute("/_authenticated/report")({
  head: () => ({
    meta: [
      { title: "Progress Report — Your Study Summary | Knowly" },
      {
        name: "description",
        content:
          "Pick a date range and get a clean, printable summary of sessions, accuracy, XP and time studied — perfect for showing a teacher or parent. Fully offline.",
      },
      { property: "og:title", content: "Progress Report — Knowly" },
      {
        property: "og:description",
        content: "A printable study summary for any date range.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <AppPage>
      <ReportPage />
    </AppPage>
  ),
});

/**
 * Preset range ending today, `daysAgo` calendar days back (not fixed
 * 24h steps, which drift across DST). Both endpoints derive from one
 * read of the clock: deriving `from` at click time but `to` from a
 * render-time `today` mixed two days when the page sat idle across
 * midnight, shrinking "Last 7 days" to 6 (CodeRabbit PR #127).
 */
function presetRange(daysAgo: number) {
  const now = new Date();
  return {
    from: dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo)),
    to: dayKey(now),
  };
}

function ReportPage() {
  const { state } = useKnowly();

  const [initialRange] = useState(() => presetRange(29));
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);

  const range = useMemo(() => parseReportRange(from, to), [from, to]);
  const summary = useMemo(
    () => summarizeReport(state.history, from, to),
    [state.history, from, to],
  );
  const maxDaily = Math.max(1, ...summary.daily.map((d) => d.answered));

  const stats = [
    { label: "Sessions", value: String(summary.sessions) },
    { label: "Questions answered", value: String(summary.answered) },
    {
      label: "Correct",
      value:
        summary.accuracy === null
          ? `${summary.correct} (no answers yet)`
          : `${summary.correct} (${summary.accuracy}%)`,
    },
    { label: "XP earned", value: String(summary.xp) },
    { label: "Time studied", value: `${summary.minutes} min` },
    { label: "Study days", value: `${summary.studyDays} of ${range.days}` },
  ];

  return (
    <div>
      <div className="print-hide">
        <PageHeader
          eyebrow="Progress"
          title="Progress Report"
          description="Pick a date range for a clean summary of everything studied in that window — then print it or save it as a PDF."
          action={
            <>
              <Button onClick={() => window.print()} disabled={!range.valid}>
                <Printer className="mr-2 size-4" /> Print report
              </Button>
              <PopoutButton />
            </>
          }
        />

        <div className="panel mb-8 flex flex-wrap items-end gap-4 p-6">
          <Field label="From">
            {(props) => (
              <Input
                {...props}
                type="date"
                value={from}
                max={to}
                onChange={(e) => setFrom(e.target.value)}
              />
            )}
          </Field>
          <Field label="To">
            {(props) => (
              <Input
                {...props}
                type="date"
                value={to}
                min={from}
                onChange={(e) => setTo(e.target.value)}
              />
            )}
          </Field>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const preset = presetRange(6);
                setFrom(preset.from);
                setTo(preset.to);
              }}
            >
              Last 7 days
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const preset = presetRange(29);
                setFrom(preset.from);
                setTo(preset.to);
              }}
            >
              Last 30 days
            </Button>
          </div>
          {range.error && (
            <p role="alert" className="w-full text-sm text-destructive">
              {range.error}
            </p>
          )}
        </div>
      </div>

      {/* A sheet of paper: light in both media (see .light-sheet), so the
          printed report never inherits dark-mode ink on a white page. */}
      <article className="light-sheet panel p-6 sm:p-8 print:border-0 print:bg-white print:p-6 print:shadow-none">
        <header className="border-b border-border pb-4 print:border-black">
          <h2 className="font-display text-xl font-bold">Study Report</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {state.settings.displayName} ·{" "}
            {range.valid
              ? `${new Date(range.fromTs).toLocaleDateString()} – ${new Date(range.toTs).toLocaleDateString()}`
              : "Pick a valid date range above"}
          </p>
        </header>

        {!range.valid || summary.sessions === 0 ? (
          <div className="py-12 text-center">
            <FileBarChart className="mx-auto mb-3 size-8 text-muted-foreground" />
            <p className="font-medium">
              {range.valid ? "No sessions in this range" : "No report for this range"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {range.valid
                ? "Study a few decks and the report will fill itself in."
                : "Fix the dates above and the report will fill itself in."}
            </p>
          </div>
        ) : (
          <>
            <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {stats.map((s) => (
                <div
                  key={s.label}
                  className="rounded-2xl border border-border bg-surface-2/50 p-5 print:border-gray-300 print:bg-transparent"
                >
                  <p className="font-display text-2xl font-bold">{s.value}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{s.label}</p>
                </div>
              ))}
            </section>

            {summary.daily.length > 0 && (
              <section className="mt-8">
                <h3 className="font-display text-base font-semibold tracking-[-0.01em]">
                  Questions per day
                </h3>
                {/* Text alternative: the bars were aria-hidden with
                    only title tooltips, so the per-day counts were
                    unavailable to screen readers (and touch). */}
                <p className="sr-only">
                  {summary.daily.map((d) => `${d.key}: ${d.answered} questions`).join(". ")}.
                </p>
                {/* Gap shrinks with range length: the zero-filled daily
                    series can hold a full year (366 bars), where a fixed
                    gap-1 alone needs ~1.5k px and the bars collapse to
                    zero width on mobile/print (CodeRabbit PR #127). */}
                <div
                  className={`mt-3 flex h-28 items-end ${
                    summary.daily.length <= 31
                      ? "gap-1"
                      : summary.daily.length <= 92
                        ? "gap-px"
                        : "gap-0"
                  }`}
                  aria-hidden="true"
                >
                  {summary.daily.map((d) => (
                    <div
                      key={d.key}
                      title={`${d.key}: ${d.answered} questions`}
                      className="flex-1 rounded-t bg-primary/70 print:bg-gray-700"
                      style={{
                        height: d.answered
                          ? `${Math.max(4, (d.answered / maxDaily) * 100)}%`
                          : "2px",
                        opacity: d.answered ? 1 : 0.25,
                      }}
                    />
                  ))}
                </div>
                <div
                  className="mt-1 flex justify-between text-[11px] text-muted-foreground"
                  aria-hidden="true"
                >
                  <span>{summary.daily[0]?.key}</span>
                  <span>{summary.daily[summary.daily.length - 1]?.key}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Every day in the range is shown — flat marks are days with no answers.
                </p>
              </section>
            )}

            {(summary.perDeck.length > 0 || summary.unattributed.sessions > 0) && (
              <section className="mt-8">
                <h3 className="font-display text-base font-semibold tracking-[-0.01em]">By deck</h3>
                <div
                  className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  tabIndex={0}
                  role="region"
                  aria-label="Sessions by deck table"
                >
                  <Table className="mt-3">
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="pl-0">Deck</TableHead>
                        <TableHead>Sessions</TableHead>
                        <TableHead>Answered</TableHead>
                        <TableHead>Accuracy</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {summary.perDeck.map((v) => (
                        <TableRow key={v.title} className="print:border-gray-300">
                          <TableCell className="max-w-[46vw] break-words pl-0 font-medium">
                            {v.title}
                          </TableCell>
                          <TableCell>{v.sessions}</TableCell>
                          <TableCell>{v.answered}</TableCell>
                          <TableCell>{v.accuracy === null ? "—" : `${v.accuracy}%`}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Only sessions from a single deck can be credited to that deck — Knowly does not
                  record which deck each answer in a mixed session came from.
                  {summary.unattributed.sessions > 0 &&
                    ` ${summary.unattributed.sessions} mixed session${summary.unattributed.sessions === 1 ? "" : "s"} (${summary.unattributed.answered} answers) ${summary.unattributed.sessions === 1 ? "is" : "are"} counted in the totals above but not in this table.`}
                </p>
              </section>
            )}
          </>
        )}
      </article>
    </div>
  );
}

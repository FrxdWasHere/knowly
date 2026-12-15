import { useEffect, useMemo, useState } from "react";
import { CalendarClock, CheckCircle2, TriangleAlert } from "lucide-react";
import { examReadiness } from "@/lib/srs";
import { cn } from "@/lib/utils";
import type { Deck } from "@/lib/types";

const STORAGE_KEY = "knowly.exam-readiness.v1";

interface SavedExamPlan {
  examDate: string;
  dailyCapacity: number;
}

function loadSaved(): SavedExamPlan {
  if (typeof window === "undefined") return { examDate: "", dailyCapacity: 30 };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { examDate: "", dailyCapacity: 30 };
    const parsed = JSON.parse(raw) as Partial<SavedExamPlan>;
    return {
      examDate: typeof parsed.examDate === "string" ? parsed.examDate : "",
      dailyCapacity:
        typeof parsed.dailyCapacity === "number" && Number.isFinite(parsed.dailyCapacity)
          ? Math.min(200, Math.max(1, Math.floor(parsed.dailyCapacity)))
          : 30,
    };
  } catch {
    return { examDate: "", dailyCapacity: 30 };
  }
}

function formatDay(t: number): string {
  return new Date(t).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/**
 * Feature 128 — exam-readiness forecast. Given an exam date, shows the
 * per-deck "ready on" date, cards per day needed, and which concepts are
 * dragging readiness — a planning view over the existing forecast buckets,
 * not a new scheduler. The exam date and daily pace persist locally.
 */
export function ExamReadinessPanel({ decks }: { decks: Deck[] }) {
  const [saved, setSaved] = useState<SavedExamPlan>(loadSaved);
  const [examDate, setExamDate] = useState(saved.examDate);
  const [dailyCapacity, setDailyCapacity] = useState(saved.dailyCapacity);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ examDate, dailyCapacity }));
    } catch {
      // storage may be unavailable; the plan simply doesn't persist
    }
  }, [examDate, dailyCapacity]);

  const readiness = useMemo(() => {
    if (!examDate) return null;
    const parsed = new Date(`${examDate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return null;
    return examReadiness(decks, parsed.getTime(), Date.now(), dailyCapacity);
  }, [decks, examDate, dailyCapacity]);

  return (
    <div className="border-t border-border pt-5">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
            <CalendarClock className="size-3.5" /> Exam readiness
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Pick your exam date and daily pace — Knowly tells you what to do each day to be ready.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs">
          Exam date
          <input
            type="date"
            value={examDate}
            onChange={(e) => setExamDate(e.target.value)}
            className="min-h-[44px] rounded-xl border border-input bg-surface px-3 text-xs outline-none transition-paper focus:border-primary focus:ring-4 focus:ring-primary/15"
          />
        </label>
        <label className="flex items-center gap-2 text-xs">
          Cards / day
          <input
            type="number"
            min={1}
            max={200}
            value={dailyCapacity}
            onChange={(e) =>
              setDailyCapacity(Math.min(200, Math.max(1, Number(e.target.value) || 1)))
            }
            className="min-h-[44px] w-16 rounded-xl border border-input bg-surface px-3 text-xs outline-none transition-paper focus:border-primary focus:ring-4 focus:ring-primary/15"
            aria-label="Cards per day"
          />
        </label>
      </div>

      {!readiness ? (
        <p className="mt-3 text-xs text-muted-foreground">Choose an exam date to see your plan.</p>
      ) : readiness.workload === 0 ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-success">
          <CheckCircle2 className="size-4" /> Nothing due before this exam — you&apos;re already
          ready.
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="font-semibold">
              {readiness.cardsPerDay} card{readiness.cardsPerDay === 1 ? "" : "s"} a day
            </span>
            <span className="text-muted-foreground">
              {readiness.workload} card{readiness.workload === 1 ? "" : "s"} before the exam ·{" "}
              {readiness.daysLeft} day{readiness.daysLeft === 1 ? "" : "s"} left
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium",
                readiness.onTrack ? "bg-success/15 text-success" : "bg-warning/15 text-warning",
              )}
            >
              {readiness.onTrack ? (
                <>
                  <CheckCircle2 className="size-3" /> Ready {formatDay(readiness.readyOn)}
                </>
              ) : (
                <>
                  <TriangleAlert className="size-3" /> Ready {formatDay(readiness.readyOn)} — after
                  the exam
                </>
              )}
            </span>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {readiness.perDeck
              .filter((d) => d.workload > 0)
              .map((d) => (
                <li key={d.deckId} className="panel-quiet px-4 py-3 text-xs leading-5">
                  <p className="flex items-center justify-between gap-2 font-medium">
                    <span className="min-w-0 truncate">{d.deckTitle}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {d.cardsPerDay}/day · ready {formatDay(d.readyOn)}
                    </span>
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {d.workload} card{d.workload === 1 ? "" : "s"} to cover
                    {d.draggingConcepts.length > 0 &&
                      ` · dragging: ${d.draggingConcepts
                        .map((c) => `${c.concept} (${c.weakCards})`)
                        .join(", ")}`}
                  </p>
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  );
}

import { useEffect, useMemo, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  Bug,
  ClipboardCopy,
  Download,
  ExternalLink,
  Eye,
  Gauge,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { loadSampleNotebook } from "@/lib/sample-notes";
import { loadDemoSocial } from "@/lib/social/demo-social";
import { PrintParityDashboard } from "@/components/print-parity-dashboard";
import { notifyDemoSessionChanged } from "@/lib/demo-session";
import { isDeveloperModeUnlocked, lockDeveloperMode } from "@/lib/developer-mode";
import { collectDue } from "@/lib/srs";
import { estimateStorageUsage, formatBytes, type StorageUsage } from "@/lib/storage-usage";
import { cn } from "@/lib/utils";
import { downloadOrShare } from "@/lib/download-or-share";
import { useKnowly } from "@/store/knowly";
import { useAuth } from "@/store/auth-context";

type ConfirmAction = "demo" | "quiz-checkpoints" | null;

const QUICK_LINKS = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/review", label: "Spaced review" },
  { to: "/weak-spots", label: "Weak spots" },
  { to: "/cram", label: "Cram mode" },
  { to: "/quiz", label: "Quiz" },
  { to: "/exam", label: "Exam" },
  { to: "/print", label: "Print" },
  { to: "/papers", label: "Past papers" },
  { to: "/focus", label: "Focus timer" },
  { to: "/courses", label: "Courses" },
  { to: "/timetable", label: "Timetable" },
  { to: "/modules", label: "Modules" },
  { to: "/modules/forge", label: "Module forge" },
  { to: "/decks", label: "Decks" },
  { to: "/cards", label: "Cards" },
  { to: "/tags", label: "Tags" },
  { to: "/bookmarks", label: "Bookmarks" },
  { to: "/labels", label: "Binder labels" },
  { to: "/forge", label: "Deck forge" },
  { to: "/deck-tools", label: "Merge & split" },
  { to: "/format", label: "Content formats" },
  { to: "/generate", label: "Prompt Studio" },
  { to: "/import", label: "Import" },
  { to: "/notes", label: "Notebooks" },
  { to: "/journal", label: "Study journal" },
  { to: "/stats", label: "Statistics" },
  { to: "/goals", label: "Goals" },
  { to: "/achievements", label: "Achievements" },
  { to: "/leeches", label: "Leeches" },
  { to: "/report", label: "Reports" },
  { to: "/snapshots", label: "Snapshots" },
  { to: "/shortcuts", label: "Keyboard shortcuts" },
  { to: "/settings", label: "Settings" },
] as const;

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="panel-quiet min-w-0 p-4">
      <p className="kpi-label truncate">{label}</p>
      <p className="mt-1.5 truncate font-display text-xl font-bold tabular-nums tracking-[-0.01em]">
        {value}
      </p>
    </div>
  );
}

export function DeveloperDashboard() {
  const { state, hydrated, setState, updateSettings, exportState, importState } = useKnowly();
  const { user, loading: authLoading } = useAuth();
  const pathname = useRouterState({ select: (router) => router.location.pathname });
  const [open, setOpen] = useState(false);
  const [storageUsage, setStorageUsage] = useState<StorageUsage | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });

  const questionCount = useMemo(() => {
    const deckQuestions = state.decks.reduce((count, deck) => count + deck.questions.length, 0);
    const courseQuestions = state.courses.reduce((count, course) => {
      let total = course.finalExam?.questions.length ?? 0;
      for (const module of course.modules) {
        total += module.quiz?.questions.length ?? 0;
        for (const lesson of module.lessons) total += lesson.questions.length;
      }
      return count + total;
    }, 0);
    const moduleQuestions = state.modules.reduce(
      (count, module) => count + module.questions.length,
      0,
    );
    return deckQuestions + courseQuestions + moduleQuestions;
  }, [state.courses, state.decks, state.modules]);

  const bookmarkedCount = useMemo(
    () => state.decks.reduce((count, deck) => count + deck.bookmarks.length, 0),
    [state.decks],
  );
  const dueCount = useMemo(() => collectDue(state.decks).length, [state.decks]);

  const diagnostics = useMemo(
    () => ({
      appVersion: __KNOWLY_VERSION__,
      buildMode: import.meta.env.MODE,
      stateVersion: state.version,
      hydrated,
      route: pathname,
      viewport,
      counts: {
        decks: state.decks.length,
        courses: state.courses.length,
        standaloneModules: state.modules.length,
        questions: questionCount,
        bookmarks: bookmarkedCount,
        dueCards: dueCount,
        historyEntries: state.history.length,
        quizResults: state.results.length,
        savedQuizCheckpoints: state.savedQuizSessions.length,
      },
      storage: storageUsage
        ? {
            usedBytes: storageUsage.usedBytes,
            quotaBytes: storageUsage.quotaBytes,
            percent: storageUsage.percent,
          }
        : null,
    }),
    [
      bookmarkedCount,
      dueCount,
      hydrated,
      pathname,
      questionCount,
      state.courses.length,
      state.decks.length,
      state.history.length,
      state.modules.length,
      state.results.length,
      state.savedQuizSessions.length,
      state.version,
      storageUsage,
      viewport,
    ],
  );

  useEffect(() => {
    const updateViewport = () =>
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    updateViewport();
    window.addEventListener("resize", updateViewport);
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void estimateStorageUsage().then((usage) => {
      if (active) setStorageUsage(usage);
    });
    return () => {
      active = false;
    };
  }, [open, state.decks.length, state.history.length, state.results.length]);

  const copyDiagnostics = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(diagnostics, null, 2));
      toast.success("Redacted diagnostics copied");
    } catch (error) {
      console.error("[DeveloperDashboard] Couldn't copy diagnostics:", error);
      toast.error("Clipboard access failed. Check this browser's permissions and try again.");
    }
  };

  const downloadBackup = async () => {
    try {
      const blob = new Blob([exportState()], { type: "application/json" });
      const result = await downloadOrShare(
        blob,
        `knowly-dev-backup-${new Date().toISOString().slice(0, 10)}.json`,
      );
      if (result === "cancelled") return;
      toast.success(
        result === "shared"
          ? "Full backup shared"
          : result === "downloaded"
            ? "Full backup downloaded"
            : "Full backup download requested — check your files",
      );
    } catch (error) {
      console.error("[DeveloperDashboard] Couldn't export backup:", error);
      toast.error("Couldn't export the backup");
    }
  };

  const confirmPendingAction = async () => {
    if (confirmAction === "demo") {
      if (authLoading) {
        toast.error("Wait for the account status check to finish", {
          description: "Then try loading the sample profile again.",
        });
        setConfirmAction(null);
        return;
      }
      if (user) {
        toast.error("Sign out before loading the sample profile", {
          description: "This prevents local demo data from syncing over your account.",
        });
        setConfirmAction(null);
        return;
      }
      // Load pre-generated sample data from public JSON files (build-time generated)
      const [profileRes, socialRes] = await Promise.all([
        fetch("/sample-profile.json"),
        fetch("/sample-social.json"),
      ]);

      if (!profileRes.ok || !socialRes.ok) {
        toast.error("Couldn't load sample data files. Try rebuilding the project.");
        setConfirmAction(null);
        return;
      }

      const sample = await profileRes.json();
      const social = await socialRes.json();

      if (!importState(JSON.stringify(sample))) {
        toast.error("Couldn't load the demo profile");
        return;
      }
      try {
        await loadSampleNotebook();
        loadDemoSocial(social);
        // The demo session starts here: the auth layer re-reads the demo
        // dataset and presents Alex as signed in (no login prompts).
        notifyDemoSessionChanged();
        toast.success("Demo profile, sample notebook and demo friends loaded");
      } catch (error) {
        toast.error("The profile loaded, but the sample notebook couldn't be created", {
          description:
            error instanceof Error ? error.message : "Check browser storage and try again.",
        });
      }
      setOpen(false);
    } else if (confirmAction === "quiz-checkpoints") {
      setState((current) => ({ ...current, savedQuizSessions: [] }));
      toast.success("Saved quiz checkpoints cleared");
    }
    setConfirmAction(null);
  };

  const confirmCopy =
    confirmAction === "demo"
      ? {
          title: "Replace this profile with the demo?",
          description:
            "This replaces local library, course, settings, progress, and study history data. Notebooks are stored separately and will remain. Sign out first to avoid syncing demo data over your account.",
          action: "Replace with demo",
        }
      : {
          title: "Clear saved quiz checkpoints?",
          description:
            "This removes every resumable quiz checkpoint. Completed results and study progress are not affected.",
          action: "Clear checkpoints",
        };

  if (!isDeveloperModeUnlocked()) return null;

  return (
    <>
      <button
        type="button"
        aria-label="Open developer dashboard"
        title="Developer dashboard"
        onClick={() => setOpen(true)}
        className="press fixed bottom-4 right-4 z-40 inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-2 text-xs font-semibold shadow-sheet transition-colors hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
      >
        <Bug className="size-4 text-primary" />
        DEV
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="fixed inset-y-3 right-3 left-auto top-3 flex h-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-[34rem] translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-[28px] p-0 shadow-overlay sm:w-[34rem]">
          <DialogHeader className="shrink-0 border-b border-border bg-card/80 p-5 pr-14">
            <div className="flex items-center gap-2">
              <span className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary">
                <Bug className="size-4" />
              </span>
              <DialogTitle>Developer Dashboard</DialogTitle>
              <Badge variant="outline" className="ml-auto">
                DEV MODE
              </Badge>
            </div>
            <DialogDescription>
              Local-only tools for inspecting, testing, and resetting this workspace.
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5 sm:p-6">
            <section aria-labelledby="dev-runtime-heading">
              <div className="mb-2 flex items-center gap-2">
                <Activity className="size-4 text-primary" />
                <h2
                  id="dev-runtime-heading"
                  className="font-display text-lg font-semibold tracking-[-0.01em]"
                >
                  Runtime snapshot
                </h2>
                <span
                  className={cn(
                    "ml-auto rounded-full px-2 py-0.5 text-[10px] font-semibold",
                    hydrated ? "bg-success/10 text-success" : "bg-warning/10 text-warning",
                  )}
                >
                  {hydrated ? "READY" : "HYDRATING"}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <Metric label="App state" value={`v${state.version}`} />
                <Metric label="Route" value={pathname || "/"} />
                <Metric label="Viewport" value={`${viewport.width} × ${viewport.height}`} />
                <Metric label="Decks" value={state.decks.length} />
                <Metric label="Questions" value={questionCount} />
                <Metric label="Bookmarks" value={bookmarkedCount} />
                <Metric label="Due cards" value={dueCount} />
                <Metric label="Quiz results" value={state.results.length} />
                <Metric label="Resume points" value={state.savedQuizSessions.length} />
              </div>
            </section>

            <section aria-labelledby="dev-storage-heading" className="panel-quiet p-5">
              <div className="flex items-center gap-2">
                <HardDrive className="size-4 text-primary" />
                <h2
                  id="dev-storage-heading"
                  className="font-display text-lg font-semibold tracking-[-0.01em]"
                >
                  Storage
                </h2>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="ml-auto h-8"
                  onClick={() => {
                    setStorageUsage(null);
                    void estimateStorageUsage().then(setStorageUsage);
                  }}
                >
                  <RefreshCw className="size-3.5" />
                  Refresh
                </Button>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                {storageUsage
                  ? `${formatBytes(storageUsage.usedBytes)} used${
                      storageUsage.quotaBytes ? ` of ${formatBytes(storageUsage.quotaBytes)}` : ""
                    }`
                  : "Open the panel to measure this browser's local storage."}
              </p>
              {storageUsage?.percent != null && (
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full w-full origin-left rounded-full bg-primary transition-transform duration-(--motion-standard)"
                    style={{ transform: `scaleX(${storageUsage.percent / 100})` }}
                  />
                </div>
              )}
            </section>

            <section aria-labelledby="dev-tools-heading">
              <div className="mb-2 flex items-center gap-2">
                <Gauge className="size-4 text-primary" />
                <h2
                  id="dev-tools-heading"
                  className="font-display text-lg font-semibold tracking-[-0.01em]"
                >
                  Developer tools
                </h2>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Button
                  type="button"
                  variant="outline"
                  className="justify-start"
                  onClick={copyDiagnostics}
                >
                  <ClipboardCopy />
                  Copy redacted diagnostics
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="justify-start"
                  onClick={downloadBackup}
                >
                  <Download />
                  Export full backup
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="justify-start"
                  onClick={() => updateSettings({ highContrast: !state.settings.highContrast })}
                >
                  <Eye />
                  {state.settings.highContrast ? "Disable" : "Enable"} high contrast
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="justify-start"
                  onClick={() => updateSettings({ reducedMotion: !state.settings.reducedMotion })}
                >
                  <ShieldCheck />
                  {state.settings.reducedMotion ? "Disable" : "Enable"} reduced motion
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="justify-start"
                  onClick={() => window.location.reload()}
                >
                  <RefreshCw />
                  Reload app
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="justify-start"
                  onClick={() => {
                    lockDeveloperMode();
                    updateSettings({ developerMode: false });
                    setOpen(false);
                    toast.success("Developer mode disabled");
                  }}
                >
                  <Bug />
                  Exit developer mode
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="justify-start text-destructive hover:text-destructive"
                  onClick={() => setConfirmAction("quiz-checkpoints")}
                >
                  <Trash2 />
                  Clear quiz checkpoints
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="justify-start sm:col-span-2"
                  onClick={() => setConfirmAction("demo")}
                >
                  Load demo profile…
                </Button>
              </div>
            </section>

            <PrintParityDashboard />

            <section aria-labelledby="dev-routes-heading">
              <div className="mb-2 flex items-center gap-2">
                <ExternalLink className="size-4 text-primary" />
                <h2
                  id="dev-routes-heading"
                  className="font-display text-lg font-semibold tracking-[-0.01em]"
                >
                  Feature launchpad
                </h2>
              </div>
              <div className="flex flex-wrap gap-2">
                {QUICK_LINKS.map((route) => (
                  <Link
                    key={route.to}
                    to={route.to}
                    onClick={() => setOpen(false)}
                    className="press inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold transition-paper hover:border-primary/40 hover:bg-primary/5"
                  >
                    {route.label}
                  </Link>
                ))}
              </div>
              {(state.decks.length > 0 || state.courses.length > 0 || state.modules.length > 0) && (
                <div className="mt-4">
                  <p className="mb-2 text-xs font-medium text-muted-foreground">
                    Open sample content directly
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {state.decks.slice(0, 3).map((deck) => (
                      <Link
                        key={deck.id}
                        to="/decks/$deckId"
                        params={{ deckId: deck.id }}
                        onClick={() => setOpen(false)}
                        className="press inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold transition-paper hover:border-primary/40 hover:bg-primary/5"
                      >
                        Deck: {deck.title}
                      </Link>
                    ))}
                    {state.decks[0] && (
                      <Link
                        to="/study/$deckId"
                        params={{ deckId: state.decks[0].id }}
                        search={{ part: undefined, stageId: undefined, activityId: undefined }}
                        onClick={() => setOpen(false)}
                        className="press inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold transition-paper hover:border-primary/40 hover:bg-primary/5"
                      >
                        Study first deck
                      </Link>
                    )}
                    {state.decks[0] && (
                      <Link
                        to="/arena/$deckId"
                        params={{ deckId: state.decks[0].id }}
                        onClick={() => setOpen(false)}
                        className="press inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold transition-paper hover:border-primary/40 hover:bg-primary/5"
                      >
                        Arena
                      </Link>
                    )}
                    {state.courses.slice(0, 3).map((course) => (
                      <Link
                        key={course.id}
                        to="/courses/$courseId"
                        params={{ courseId: course.id }}
                        onClick={() => setOpen(false)}
                        className="press inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold transition-paper hover:border-primary/40 hover:bg-primary/5"
                      >
                        Course: {course.title}
                      </Link>
                    ))}
                    {state.courses[0] && (
                      <>
                        <Link
                          to="/courses/$courseId/edit"
                          params={{ courseId: state.courses[0].id }}
                          onClick={() => setOpen(false)}
                          className="press inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold transition-paper hover:border-primary/40 hover:bg-primary/5"
                        >
                          Edit first course
                        </Link>
                        <Link
                          to="/courses/$courseId/quiz"
                          params={{ courseId: state.courses[0].id }}
                          onClick={() => setOpen(false)}
                          className="press inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold transition-paper hover:border-primary/40 hover:bg-primary/5"
                        >
                          Course quiz
                        </Link>
                        {state.courses[0].modules[0]?.lessons[0] && (
                          <Link
                            to="/courses/$courseId/lessons/$lessonId"
                            params={{
                              courseId: state.courses[0].id,
                              lessonId: state.courses[0].modules[0].lessons[0].id,
                            }}
                            onClick={() => setOpen(false)}
                            className="press inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold transition-paper hover:border-primary/40 hover:bg-primary/5"
                          >
                            Sample lesson
                          </Link>
                        )}
                      </>
                    )}
                    {state.modules.slice(0, 3).map((module) => (
                      <Link
                        key={module.id}
                        to="/modules/$moduleId"
                        params={{ moduleId: module.id }}
                        onClick={() => setOpen(false)}
                        className="press inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold transition-paper hover:border-primary/40 hover:bg-primary/5"
                      >
                        Module: {module.title}
                      </Link>
                    ))}
                    {state.modules[0] && (
                      <Link
                        to="/modules/$moduleId/print"
                        params={{ moduleId: state.modules[0].id }}
                        onClick={() => setOpen(false)}
                        className="press inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold transition-paper hover:border-primary/40 hover:bg-primary/5"
                      >
                        Print first module
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </section>

            <details className="panel-quiet p-5">
              <summary className="flex min-h-11 cursor-pointer items-center font-display text-base font-semibold">
                Inspect redacted state summary
              </summary>
              <pre className="mt-3 max-h-56 overflow-auto rounded-2xl border border-border bg-surface p-4 font-mono text-[11px] leading-5 text-muted-foreground">
                {JSON.stringify(diagnostics, null, 2)}
              </pre>
            </details>

            <p className="flex items-center gap-2 text-[11px] leading-5 text-muted-foreground">
              <ShieldCheck className="size-3.5 shrink-0 text-success" />
              Available only in Vite development builds. The hatch passphrase is client-visible;
              sign out before loading sample data. Diagnostics omit study content.
            </p>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={confirmAction !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setConfirmAction(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmCopy.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirmCopy.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={
                confirmAction === "demo"
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : ""
              }
              onClick={confirmPendingAction}
            >
              {confirmCopy.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

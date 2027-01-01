import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  AtSign,
  BarChart3,
  Bell,
  BookOpen,
  CalendarCheck,
  CheckCheck,
  ChevronRight,
  Cloud,
  Contrast,
  Download,
  Droplets,
  Eye,
  Gauge,
  GraduationCap,
  HardDrive,
  ImagePlus,
  Keyboard,
  KeyRound,
  Lightbulb,
  Monitor,
  Moon,
  ListChecks,
  RotateCcw,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Sprout,
  Sun,
  Target,
  Timer,
  Trash2,
  Trophy,
  Type,
  type LucideIcon,
  Upload,
  UserRound,
  Users,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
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
import { DocumentThemePicker } from "@/components/reading/document-theme-picker";
import { AvatarCropDialog } from "@/components/avatar-crop-dialog";
import {
  AVATAR_EMOJIS,
  GRADE_LEVELS,
  STUDY_REASONS,
  STUDY_TIMES,
  SUBJECT_SUGGESTIONS,
} from "@/lib/defaults";
import { fileToWallpaperDataUrl } from "@/lib/wallpaper";
import { clearAvatar, fileToAvatarDataUrl, saveAvatar } from "@/lib/avatar-store";
import { clearWallpaper, saveWallpaper } from "@/lib/wallpaper-store";
import {
  estimateStorageUsage,
  formatBytes,
  getStorageBreakdown,
  type StorageBreakdown,
  type StorageUsage,
} from "@/lib/storage-usage";
import {
  applyBackupBundle,
  assembleBackupBundle,
  describeBackupPreview,
  parseBackupBundle,
  type BackupBundle,
  type BackupPreview,
} from "@/lib/backup-v2";
import { clearCloudLocalContent, replaceCloudLocalContent } from "@/lib/cloud-local-content";
import { clearAllNotes, replaceAllNotes } from "@/lib/notes/db";
import { clearRouteTenState } from "@/features/route-ten/store";
import { pruneStoredCopies } from "@/lib/account-devices";
import { useWallpaperUrl } from "@/hooks/use-wallpaper-url";
import { useAvatarUrl } from "@/lib/use-avatar-url";
import { clearCorruptStateVerified, useKnowly } from "@/store/knowly";
import { useAuth } from "@/store/auth-context";
import { useCloudSync } from "@/store/cloud-sync-context";
import { cn } from "@/lib/utils";
import type { Settings } from "@/lib/types";
import { DEFAULT_SIDEBAR_GROUPS } from "@/lib/sidebar-preferences";
import { loadSampleNotebook } from "@/lib/sample-notes";
import { hasDemoSocial, loadDemoSocial } from "@/lib/social/demo-social";
import {
  getChatNotificationPermission,
  isChatNotificationSupported,
  requestChatNotificationPermission,
  useChatNotificationPreferences,
  type ChatNotificationPermission,
} from "@/lib/social/chat-notifications";
import {
  getPrivacyPreferences,
  savePrivacyPreferences,
  subscribePrivacyPreferences,
  type PrivacyPreferences,
} from "@/lib/social/privacy-preferences";
import { ChatPushSetup } from "@/components/social/chat-push-setup";
import { exitDemoSession, notifyDemoSessionChanged } from "@/lib/demo-session";
import { isDevHatchEnabled, unlockDeveloperMode } from "@/lib/developer-mode";
import { InstallAppButton } from "@/components/app-install";
import { ThemePicker } from "@/components/theme-picker";
import { useAppInstall } from "@/lib/app-install-context";
import { downloadOrShare } from "@/lib/download-or-share";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Appearance, Study & Data Controls | Knowly" },
      {
        name: "description",
        content:
          "Tune the Knowly appearance, density, accessibility, study behaviour and gamification, then export, import or wipe all locally stored Knowly data.",
      },
      { property: "og:title", content: "Settings — Knowly" },
      {
        property: "og:description",
        content: "Full control over appearance, accessibility, study rules and your local data.",
      },
    ],
  }),
  component: () => (
    <AppPage>
      <SettingsPage />
    </AppPage>
  ),
});

/* ------------------------------------------------------------------ */
/* iOS-style building blocks: grouped cards, icon tiles, rows          */
/* ------------------------------------------------------------------ */

function Tile({ icon: Icon, tint }: { icon: LucideIcon; tint: string }) {
  // `tint` is a theme CSS variable name (e.g. "--primary") so tiles always
  // recolor with the active theme instead of a fixed palette.
  return (
    <span
      className="grid size-9 shrink-0 place-items-center rounded-xl"
      style={{
        background: `color-mix(in oklab, var(${tint}, var(--primary)) 18%, transparent)`,
        color: `var(${tint}, var(--primary))`,
      }}
    >
      <Icon className="size-[18px]" strokeWidth={2.2} />
    </span>
  );
}

function Group({
  title,
  footer,
  children,
}: {
  title: string;
  footer?: string;
  children: React.ReactNode;
}) {
  const sectionId = `settings-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section id={sectionId} className="anim-fade-up scroll-mt-36">
      <div className="flex items-center gap-3 px-1 pb-2.5">
        <h2 className="eyebrow shrink-0">{title}</h2>
        <span aria-hidden className="h-px flex-1 bg-border" />
      </div>
      <div className="panel divide-y divide-border overflow-hidden">{children}</div>
      {footer && (
        <p className="px-1 pt-2.5 text-[13px] leading-5 text-muted-foreground">{footer}</p>
      )}
    </section>
  );
}

function ToggleRow({
  icon,
  tint,
  label,
  hint,
  checked,
  onChange,
}: {
  icon: LucideIcon;
  tint: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex min-h-14 items-center gap-3.5 px-5 py-3 transition-colors hover:bg-surface-2/60">
      <Tile icon={icon} tint={tint} />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-medium">{label}</span>
        {hint && (
          <span className="mt-0.5 block text-[13px] leading-5 text-muted-foreground">{hint}</span>
        )}
      </span>
      <span
        aria-hidden
        className={cn(
          "w-7 shrink-0 text-right font-mono text-xs font-semibold",
          checked ? "text-primary" : "text-muted-foreground",
        )}
      >
        {checked ? "On" : "Off"}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </div>
  );
}

function SliderBlock({
  icon,
  tint,
  label,
  value,
  hint,
  children,
}: {
  icon?: LucideIcon;
  tint?: string;
  label: string;
  value: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="px-5 py-4">
      <div className="flex items-center gap-3">
        {icon && tint && <Tile icon={icon} tint={tint} />}
        <span className="min-w-0 flex-1 truncate text-[15px]">{label}</span>
        <span className="chip shrink-0 font-mono tabular-nums">{value}</span>
      </div>
      <div className={cn(icon && tint && "pl-12", "mt-2")}>{children}</div>
      {hint && (
        <p className={cn(icon && tint && "pl-12", "mt-1.5 text-[13px] text-muted-foreground")}>
          {hint}
        </p>
      )}
    </div>
  );
}

function ActionRow({
  icon,
  tint,
  label,
  hint,
  destructive,
  onClick,
}: {
  icon: LucideIcon;
  tint: string;
  label: string;
  hint?: string;
  destructive?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="press flex min-h-14 w-full items-center gap-3.5 px-5 py-3 text-left transition-colors hover:bg-surface-2"
    >
      <Tile icon={icon} tint={tint} />
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-[15px]", destructive && "text-destructive")}>
          {label}
        </span>
        {hint && <span className="block truncate text-[13px] text-muted-foreground">{hint}</span>}
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

function Segmented<T extends string>({
  label,
  ariaLabel,
  options,
  value,
  onChange,
}: {
  label: string;
  ariaLabel: string;
  options: { value: T; label: string; icon?: LucideIcon }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="px-5 py-4">
      <p className="mb-2.5 text-[15px] font-medium">{label}</p>
      <SegmentedControl
        value={value}
        onChange={(next) => onChange(next as T)}
        label={ariaLabel}
        layout="fill"
      >
        {options.map((o) => {
          const OptionIcon = o.icon;
          return (
            <SegmentedControlItem
              key={o.value}
              value={o.value}
              label={o.label}
              icon={OptionIcon ? <OptionIcon className="size-3.5" aria-hidden /> : undefined}
            />
          );
        })}
      </SegmentedControl>
    </div>
  );
}

function ChipRow({
  label,
  count,
  children,
}: {
  label: string;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <div className="px-5 py-4">
      <p className="mb-2.5 text-[15px] font-medium">
        {label}
        {count !== undefined && count > 0 && (
          <span className="chip ml-2 align-middle font-mono tabular-nums">{count} selected</span>
        )}
      </p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "press min-h-11 rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-medium transition-paper hover:border-primary/40",
        active && "border-primary bg-primary font-semibold text-primary-foreground shadow-sheet",
      )}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */

/**
 * Appearance lab (Phase 6): a live miniature of the app sheet that reacts
 * to the real settings state below it — theme, Potato Mode, motion,
 * density, type scale, corner radius and button size. The mock itself is
 * decorative (aria-hidden); the mono chips under it state the same values
 * in text. Potato Mode is device-local (see store/knowly.tsx) and this
 * preview only reads it — nothing here changes that semantics.
 */
function AppearanceLab({ s }: { s: Settings }) {
  const motionOff = s.reducedMotion || s.potatoMode;
  const ThemeIcon = s.theme === "dark" ? Moon : s.theme === "system" ? Monitor : Sun;
  const themeLabel = s.theme === "dark" ? "Dark" : s.theme === "system" ? "System" : "Light";
  const densityPad = s.density === "compact" ? "p-2.5" : s.density === "spacious" ? "p-6" : "p-3";
  const densityGap =
    s.density === "compact" ? "gap-2" : s.density === "spacious" ? "gap-4" : "gap-3";
  const buttonH = s.buttonSize === "sm" ? 38 : s.buttonSize === "lg" ? 52 : 44;
  const chips: [string, string][] = [
    ["Theme", themeLabel],
    ["Potato", s.potatoMode ? "On · this device" : "Off"],
    ["Motion", motionOff ? "Off" : `${s.animationSpeed.toFixed(2)}\u00d7`],
    ["Density", s.density],
    ["Type", `${s.fontScale.toFixed(2)}\u00d7`],
    ["Corners", `${s.radius.toFixed(2)}rem`],
  ];
  return (
    <div className="px-5 py-5" role="region" aria-label="Appearance preview">
      <div className="flex items-center justify-between gap-3">
        <p className="eyebrow">Appearance lab</p>
        <span className="chip font-mono tabular-nums">
          <ThemeIcon className="size-3.5 text-primary" aria-hidden /> {themeLabel} theme
        </span>
      </div>
      <div
        aria-hidden
        className={cn(
          "mt-3 rounded-3xl border border-border bg-surface-2/60 p-3 sm:p-4",
          !s.potatoMode && "dot-grid-soft",
        )}
      >
        <div
          className={cn(
            "flex border border-border bg-surface transition-paper",
            densityGap,
            densityPad,
            s.potatoMode ? "shadow-none" : "shadow-sheet",
          )}
          style={{ borderRadius: `${s.radius}rem` }}
        >
          <div className="hidden w-14 shrink-0 flex-col gap-2 sm:flex">
            <span className="h-2.5 w-10 rounded-full bg-primary" />
            <span className="h-2 w-full rounded-full bg-surface-hover" />
            <span className="h-2 w-4/5 rounded-full bg-surface-hover" />
            <span className="h-2 w-full rounded-full bg-surface-hover" />
          </div>
          <div className={cn("flex min-w-0 flex-1 flex-col", densityGap)}>
            <p
              className="font-display font-semibold tracking-[-0.02em]"
              style={{ fontSize: "1.25rem", lineHeight: 1.15 }}
            >
              Good evening, {s.displayName.trim() || "student"}
            </p>
            <p className="text-[13px] leading-5 text-muted-foreground">
              {s.potatoMode
                ? "Potato Mode: flat sheets, still motion, same library."
                : "A bound sheet on warm paper, tuned exactly how you left it."}
            </p>
            {s.showProgressBars && (
              <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                <div
                  className="h-full w-full origin-left rounded-full bg-primary transition-transform duration-(--motion-standard)"
                  style={{ transform: "scaleX(0.62)" }}
                />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground"
                style={{ height: buttonH }}
              >
                Start review
              </span>
              <span
                className="inline-flex items-center rounded-full border border-border bg-surface px-4 text-[13px] font-semibold"
                style={{ height: buttonH }}
              >
                Library
              </span>
            </div>
          </div>
        </div>
      </div>
      <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Current appearance settings">
        {chips.map(([label, value]) => (
          <li key={label} className="chip font-mono tabular-nums">
            <span className="text-muted-foreground">{label}</span> {value}
          </li>
        ))}
      </ul>
      <p className="mt-2.5 text-[13px] leading-5 text-muted-foreground">
        Live preview — every control below moves this sheet as you change it. Potato Mode applies on
        this device only and stills all motion while it is on.
      </p>
    </div>
  );
}

function SettingsPage() {
  const { state, updateSettings, setWallpaper, setAvatar, resetSettings, resetAll, importState } =
    useKnowly();
  const { canInstall, installed, isIos } = useAppInstall();
  const s = state.settings;
  const { user, loading: authLoading } = useAuth();
  const {
    hasCloudCopy,
    eraseCloudCopy,
    pauseAutoPush,
    clearAllLocalSnapshots,
    clearAllRecoveryBackups,
  } = useCloudSync();
  const wallpaperUrl = useWallpaperUrl(s.wallpaper);
  const avatarUrl = useAvatarUrl(s.avatarImage);
  const fileRef = useRef<HTMLInputElement>(null);
  const wallpaperRef = useRef<HTMLInputElement>(null);
  const avatarRef = useRef<HTMLInputElement>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [confirmResetSettings, setConfirmResetSettings] = useState(false);
  // Chat notifications (item #82): opt-in OS notifications for DMs and
  // @mentions, stored locally (not synced — they are per-device).
  const [chatPrefs, setChatPrefs] = useChatNotificationPreferences();
  // Privacy preferences (FOSS audit item 6): per-device opt-outs for
  // presence, typing, read receipts, activity feed and leagues.
  const [privacyPrefs, setPrivacyPrefsState] = useState<PrivacyPreferences>(getPrivacyPreferences);
  const setPrivacyPref = (patch: Partial<PrivacyPreferences>) => {
    const next = { ...privacyPrefs, ...patch };
    if (!savePrivacyPreferences(next)) {
      // Do not show the opt-out as saved when persistence failed:
      // the switch stays on the effective preference.
      toast.error("Could not save that privacy setting on this device.");
      return;
    }
    setPrivacyPrefsState(next);
  };
  // Keep the switches in step with changes from another tab.
  useEffect(() => subscribePrivacyPreferences((prefs) => setPrivacyPrefsState(prefs)), []);
  const [chatPermission, setChatPermission] = useState<ChatNotificationPermission>(
    getChatNotificationPermission,
  );
  const chatSupported = isChatNotificationSupported();
  const toggleChatNotifications = async (on: boolean) => {
    if (!on) {
      setChatPrefs({ enabled: false });
      return;
    }
    // Turning on asks the browser first: without permission the toggle
    // would promise notifications it cannot deliver.
    const permission = await requestChatNotificationPermission();
    setChatPermission(permission);
    if (permission === "granted") {
      setChatPrefs({ enabled: true });
    }
  };
  // Item 96: a demo dataset can sit on this device with nobody signed in
  // (the demo session). Re-checked when the page opens; clearing it ends
  // the demo and removes Alex's fake friends and chats for good.
  const [demoDataPresent, setDemoDataPresent] = useState(() => hasDemoSocial());
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  // Item 145: the health breakdown (state / notebooks / avatar /
  // wallpaper / snapshots / recovery backups) behind the meter.
  const [breakdown, setBreakdown] = useState<StorageBreakdown | null>(null);
  const [pruning, setPruning] = useState(false);
  // Item 141: a parsed v2 bundle awaiting the user's confirm, so an
  // import shows what it will replace before it applies.
  const [backupPreview, setBackupPreview] = useState<{
    preview: BackupPreview;
    bundle: BackupBundle;
  } | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [cropDialogOpen, setCropDialogOpen] = useState(false);
  const [pendingCropImage, setPendingCropImage] = useState<string | null>(null);
  const [versionTaps, setVersionTaps] = useState(0);
  const [secretRevealed, setSecretRevealed] = useState(false);
  const [demoPassAnswer, setDemoPassAnswer] = useState("");
  const [demoPassError, setDemoPassError] = useState("");
  const [confirmDemoLoad, setConfirmDemoLoad] = useState(false);
  const devHatchPassword = isDevHatchEnabled()
    ? import.meta.env.VITE_DEV_HATCH_PASSWORD?.trim()
    : undefined;
  const profileHasData =
    state.onboardingComplete ||
    state.decks.length > 0 ||
    state.courses.length > 0 ||
    state.modules.length > 0 ||
    state.history.length > 0 ||
    state.results.length > 0 ||
    state.journal.length > 0;

  // Fix #1: erasing must never silently destroy the cloud copy. When
  // signed in with a cloud copy the dialog offers a choice: wipe this
  // device only (pause the auto-push first, so the empty library is
  // never uploaded) or wipe everywhere (erase the cloud copy first, so
  // a cloud failure leaves the local library intact).
  // An erase is only done once every local copy that could resurrect
  // the library is gone — restore points and module print pages
  // (clearCloudLocalContent; resetAll already cleared the restore
  // points synchronously), every account's stashed local snapshot
  // (item 104), every recovery backup, the corrupt-blob quarantine
  // (blob + meta), and the avatar/wallpaper stores (awaited and
  // verified, not fire-and-forget). Erase-everywhere also clears the
  // notebooks: leaving them let the next cloud capture re-upload
  // them into the just-erased cloud copy. Erase-this-device keeps
  // notebooks, as the dialog promises, because the cloud copy (which
  // already holds them) survives. All awaited before any success
  // toast, so a failure is reported instead of silently leaving
  // copies behind.
  const eraseLocalCopies = async (includeNotebooks: boolean): Promise<boolean> => {
    try {
      await Promise.all([
        clearCloudLocalContent(),
        clearAllLocalSnapshots(),
        clearAllRecoveryBackups(),
        clearCorruptStateVerified(),
        clearAvatar(),
        clearWallpaper(),
        Promise.resolve(clearRouteTenState()),
        ...(includeNotebooks ? [clearAllNotes()] : []),
      ]);
      return true;
    } catch {
      toast.error(
        "Your library was erased, but some saved copies on this device could not be removed — try erasing again",
      );
      return false;
    }
  };
  const eraseThisDeviceOnly = async () => {
    pauseAutoPush();
    resetAll();
    // A wipe ends the demo session too: the demo dataset is device data,
    // and leaving it behind would show Alex as signed in with nothing left.
    exitDemoSession();
    if (await eraseLocalCopies(false)) {
      toast.success("All data erased from this device — your cloud copy was kept");
    }
  };
  const eraseEverywhere = async () => {
    try {
      await eraseCloudCopy();
    } catch {
      toast.error("Could not erase the cloud copy — nothing on this device was erased");
      return;
    }
    // Skip the first auto-push after the wipe: the cloud copy is the
    // empty erase revision, and nothing local may be captured into it
    // before the local copies below are confirmed gone.
    pauseAutoPush();
    resetAll();
    exitDemoSession();
    if (await eraseLocalCopies(true)) {
      toast.success("All data erased, including your cloud copy");
    }
  };

  // Re-measure whenever the sizeable parts of the state change.
  useEffect(() => {
    let alive = true;
    void estimateStorageUsage().then((next) => {
      if (alive) setUsage(next);
    });
    void getStorageBreakdown().then((next) => {
      if (alive) setBreakdown(next);
    });
    return () => {
      alive = false;
    };
  }, [
    state.decks.length,
    state.history.length,
    state.results.length,
    state.journal.length,
    s.wallpaper,
  ]);

  const refreshStorage = () => {
    void estimateStorageUsage().then(setUsage);
    void getStorageBreakdown().then(setBreakdown);
  };

  const pruneStorage = async () => {
    setPruning(true);
    try {
      const removed = await pruneStoredCopies(user?.id ?? null);
      toast.success(
        removed > 0
          ? `Cleaned up ${removed} old ${removed === 1 ? "copy" : "copies"}`
          : "Nothing old to clean up — your stored copies are already tidy",
      );
      refreshStorage();
    } catch {
      toast.error("Couldn't clean up old copies — try again");
    } finally {
      setPruning(false);
    }
  };

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    updateSettings({ [key]: value } as Partial<Settings>);

  const download = async () => {
    // Item 141: a full backup v2 — one file with everything (state,
    // notebooks, restore points, avatar, wallpaper) and a manifest.
    setBackupBusy(true);
    try {
      const bundle = await assembleBackupBundle(state, __KNOWLY_VERSION__);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const result = await downloadOrShare(
        blob,
        `knowly-full-backup-${new Date().toISOString().slice(0, 10)}.json`,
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
      toast.error(error instanceof Error ? error.message : "Couldn't create the backup file");
    } finally {
      setBackupBusy(false);
    }
  };

  /** Parses a chosen backup file: v2 shows a preview first, v1 imports directly. */
  const handleBackupFile = async (text: string) => {
    const parsed = parseBackupBundle(text);
    if (parsed.ok) {
      setBackupPreview({ preview: parsed.preview, bundle: parsed.bundle });
      return;
    }
    if (parsed.error.includes("older (v1) backup")) {
      const ok = importState(text);
      toast[ok ? "success" : "error"](
        ok ? "Backup restored" : "That file isn't a valid Knowly backup",
      );
      return;
    }
    toast.error(parsed.error);
  };

  const restorePreviewedBackup = async () => {
    if (!backupPreview) return;
    setBackupBusy(true);
    try {
      const ok = await applyBackupBundle(backupPreview.bundle, {
        importState,
        replaceNotes: replaceAllNotes,
        replaceLocalContent: replaceCloudLocalContent,
        saveAvatar,
        saveWallpaper,
      });
      if (ok) {
        toast.success(
          `Backup restored — ${backupPreview.preview.counts.decks} decks, ${backupPreview.preview.counts.notebooks} notebooks`,
        );
        setBackupPreview(null);
        refreshStorage();
      } else {
        toast.error("That backup's library couldn't be imported");
      }
    } catch {
      toast.error("That backup couldn't be restored");
    } finally {
      setBackupBusy(false);
    }
  };

  const answerDemoPassQuestion = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!devHatchPassword) {
      setDemoPassError("Set VITE_DEV_HATCH_PASSWORD in your local environment to unlock dev mode.");
      return;
    }
    if (demoPassAnswer !== devHatchPassword) {
      setDemoPassError("That passphrase didn't match.");
      return;
    }
    if (authLoading) {
      setDemoPassError("Wait for the account status check to finish, then try again.");
      return;
    }
    if (user) {
      setDemoPassError(
        "Sign out before loading sample data so it can't replace your cloud profile.",
      );
      return;
    }

    setDemoPassError("");
    unlockDeveloperMode();
    updateSettings({ developerMode: true });
    toast.success("Developer hatch unlocked.");
    if (profileHasData) {
      setConfirmDemoLoad(true);
    } else {
      void replaceWithDemoProfile();
    }
  };

  const replaceWithDemoProfile = async () => {
    if (authLoading) {
      setConfirmDemoLoad(false);
      toast.error("Wait for the account status check to finish", {
        description: "Then try loading the sample profile again.",
      });
      return;
    }
    if (user) {
      setConfirmDemoLoad(false);
      toast.error("Sign out before loading the sample profile", {
        description: "This prevents local demo data from syncing over your account.",
      });
      return;
    }
    // Fetch both files before importing anything: the demo is the profile
    // AND the friends/chats. (This used to load only the profile, so
    // Alex's friends and conversations never appeared after loading the
    // demo from Settings.)
    const [profileRes, socialRes] = await Promise.all([
      fetch("/sample-profile.json"),
      fetch("/sample-social.json"),
    ]);
    if (!profileRes.ok || !socialRes.ok) {
      toast.error("Couldn't load demo profile data. Try rebuilding the project.");
      return;
    }
    const sample = await profileRes.json();
    const social = await socialRes.json();
    if (!importState(JSON.stringify(sample))) {
      toast.error("Couldn't load the demo profile");
      return;
    }
    setConfirmDemoLoad(false);
    setSecretRevealed(false);
    setDemoPassAnswer("");
    setDemoPassError("");
    setVersionTaps(0);
    updateSettings({ developerMode: true });
    try {
      await loadSampleNotebook();
      loadDemoSocial(social);
      // The demo session starts here: the auth layer re-reads the demo
      // dataset and presents Alex as signed in (no login prompts).
      notifyDemoSessionChanged();
    } catch (error) {
      toast.error("The profile loaded, but the sample notebook couldn't be created", {
        description:
          error instanceof Error ? error.message : "Check browser storage and try again.",
      });
      return;
    }
    toast.success(
      `Demo profile loaded — ${sample.decks.length} decks, ${sample.courses.length} courses, ${sample.modules.length} modules, and a sample notebook ready to explore.`,
    );
  };

  const profileSubtitle = [s.school, s.gradeLevel].filter(Boolean).join(" · ") || "Study profile";

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Settings"
        title="Settings"
        description="Everything is stored on this device and kept in step with your account."
        action={
          <Button variant="outline" size="sm" onClick={() => setConfirmResetSettings(true)}>
            <RotateCcw /> Reset settings
          </Button>
        }
      />

      <nav className="jump-nav print-hide mb-6" aria-label="Settings sections">
        {[
          "Account",
          "Profile",
          "Appearance",
          "Accessibility",
          "Study",
          "Gamification",
          "Offline & install",
          "Data & Storage",
          "About",
        ].map((label, index) => (
          <a key={label} href={`#settings-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
            <span aria-hidden className="jump-nav-index">
              {String(index + 1).padStart(2, "0")}
            </span>
            {label}
          </a>
        ))}
      </nav>

      <div className="space-y-9">
        {/* Profile banner, iOS Apple-Account style */}
        <div className="panel dot-grid-soft anim-fade-up p-6 sm:p-7">
          <div className="flex items-center gap-5">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt="Your avatar"
                className="size-[72px] shrink-0 rounded-2xl object-cover border border-border shadow-sheet"
              />
            ) : (
              <span className="grid size-[72px] shrink-0 place-items-center rounded-2xl border border-border bg-primary/10 text-3xl shadow-sheet">
                {s.avatarEmoji || "🌊"}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-2xl font-bold tracking-[-0.02em]">
                {s.displayName || "Study Profile"}
              </p>
              <p className="mt-0.5 truncate text-[13px] text-muted-foreground">{profileSubtitle}</p>
              <p className="mt-3 flex flex-wrap gap-1.5">
                <span className="chip font-mono tabular-nums">Goal {s.dailyGoal}/day</span>
                <span className="chip font-mono tabular-nums">
                  {s.focusSubjects.length} focus subject{s.focusSubjects.length === 1 ? "" : "s"}
                </span>
                <span className="chip font-mono tabular-nums">
                  {state.decks.length} deck{state.decks.length === 1 ? "" : "s"} on this device
                </span>
              </p>
            </div>
          </div>
        </div>

        <Group title="Account" footer="Your library follows this account between devices.">
          <Link
            to="/account"
            className="flex items-center gap-3 px-5 py-4 transition-colors hover:bg-surface-2"
          >
            <Tile icon={Cloud} tint="--primary" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">Account & cloud sync</p>
              <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
                {user?.email ?? "Not signed in"}
              </p>
            </div>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
          {!user && demoDataPresent && (
            <button
              type="button"
              className="flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-surface-2"
              onClick={() => {
                exitDemoSession();
                setDemoDataPresent(false);
                toast.success("Demo data cleared — Alex's friends and chats are gone");
              }}
            >
              <Tile icon={Trash2} tint="--warning" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">Clear demo data</p>
                <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">
                  Removes the stored demo friends, chats and profile so they can&apos;t come back
                  after a real sign-in. Your local library is untouched.
                </p>
              </div>
            </button>
          )}
        </Group>

        <Group title="Profile" footer="Used across the dashboard, study sessions and reports.">
          <div className="px-5 py-4">
            <Label className="text-[15px]">Avatar</Label>
            <div className="mt-2 flex flex-wrap gap-1.5 items-center">
              {AVATAR_EMOJIS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => {
                    set("avatarEmoji", e);
                    if (avatarUrl) setAvatar(null); // Clear image if switching to emoji
                  }}
                  aria-pressed={s.avatarEmoji === e && !avatarUrl}
                  className={cn(
                    "press grid size-11 place-items-center rounded-2xl border border-transparent text-lg transition-paper hover:bg-surface-2",
                    s.avatarEmoji === e && !avatarUrl && "scale-110 border-primary bg-primary/15",
                  )}
                >
                  {e}
                </button>
              ))}
              <button
                type="button"
                onClick={() => avatarRef.current?.click()}
                className={cn(
                  "press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-surface px-4 text-sm font-semibold transition-paper hover:shadow-lift hover:-translate-y-0.5",
                  avatarUrl && "border-primary bg-primary/10",
                )}
                title="Upload a custom image"
              >
                <Upload className="size-4" />
                Upload
              </button>
              <input
                ref={avatarRef}
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    const dataUrl = await fileToAvatarDataUrl(file);
                    setPendingCropImage(dataUrl);
                    setCropDialogOpen(true);
                  } catch (err) {
                    toast.error((err as Error).message);
                  }
                }}
              />
              {avatarUrl && (
                <button
                  type="button"
                  onClick={() => setAvatar(null)}
                  className="hit-44 grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-destructive"
                  title="Remove custom avatar"
                  aria-label="Remove custom avatar"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
            {avatarUrl && (
              <div className="mt-3 flex items-center gap-2">
                <img
                  src={avatarUrl}
                  alt="Your custom avatar preview"
                  className="size-12 rounded-lg object-cover border border-border"
                />
                <p className="text-xs text-muted-foreground">Custom avatar preview</p>
              </div>
            )}
          </div>
          <div className="flex items-center gap-3 px-5 py-3">
            <Tile icon={UserRound} tint="--primary" />
            <label htmlFor="settings-display-name" className="shrink-0 text-[15px]">
              Name
            </label>
            <input
              id="settings-display-name"
              value={s.displayName}
              maxLength={40}
              placeholder="Your name"
              autoComplete="name"
              onChange={(e) => set("displayName", e.target.value)}
              className="min-w-0 flex-1 rounded-md border-0 bg-transparent px-2 py-1 text-right text-[15px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <div className="flex items-center gap-3 px-5 py-3">
            <Tile icon={GraduationCap} tint="--accent" />
            <label htmlFor="settings-school" className="shrink-0 text-[15px]">
              School
            </label>
            <input
              id="settings-school"
              value={s.school}
              maxLength={80}
              placeholder="Optional"
              autoComplete="organization"
              onChange={(e) => set("school", e.target.value)}
              className="min-w-0 flex-1 rounded-md border-0 bg-transparent px-2 py-1 text-right text-[15px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <ChipRow label="Grade level">
            {GRADE_LEVELS.map((g) => (
              <Chip key={g} active={s.gradeLevel === g} onClick={() => set("gradeLevel", g)}>
                {g}
              </Chip>
            ))}
          </ChipRow>
          <ChipRow label="Focus subjects" count={s.focusSubjects.length}>
            {SUBJECT_SUGGESTIONS.map((sub) => {
              const on = s.focusSubjects.includes(sub);
              return (
                <Chip
                  key={sub}
                  active={on}
                  onClick={() =>
                    set(
                      "focusSubjects",
                      on ? s.focusSubjects.filter((x) => x !== sub) : [...s.focusSubjects, sub],
                    )
                  }
                >
                  {sub}
                </Chip>
              );
            })}
          </ChipRow>
          <ChipRow label="Why are you studying?">
            {STUDY_REASONS.map((r) => (
              <Chip
                key={r}
                active={s.studyReason === r}
                onClick={() => set("studyReason", s.studyReason === r ? "" : r)}
              >
                {r}
              </Chip>
            ))}
          </ChipRow>
          <ChipRow label="When do you usually study?">
            {STUDY_TIMES.map((t) => (
              <Chip
                key={t}
                active={s.preferredStudyTime === t}
                onClick={() => set("preferredStudyTime", s.preferredStudyTime === t ? "" : t)}
              >
                {t}
              </Chip>
            ))}
          </ChipRow>
          <SliderBlock
            icon={Target}
            tint="--success"
            label="Daily goal"
            value={`${s.dailyGoal} questions`}
          >
            <Slider
              aria-label="Daily goal"
              value={[s.dailyGoal]}
              min={5}
              max={200}
              step={5}
              onValueChange={([v]) => set("dailyGoal", v)}
            />
          </SliderBlock>
          <ToggleRow
            icon={ShieldCheck}
            tint="--primary"
            label="Confirm before leaving a session"
            checked={s.confirmBeforeExit}
            onChange={(v) => set("confirmBeforeExit", v)}
          />
        </Group>

        <Group
          title="Social profile"
          footer="Your display name, username, avatar and showcase for friends. Saved locally first, synced online when you're signed in."
        >
          <Link
            to="/social-profile"
            className="flex items-center gap-3 px-5 py-4 transition-colors hover:bg-surface-2"
          >
            <Tile icon={Users} tint="--primary" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">Social profile</p>
              <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
                {s.displayName
                  ? `Sharing as ${s.displayName}`
                  : "Set your username, avatar and showcase"}
              </p>
            </div>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        </Group>

        <Group
          title="Chat notifications"
          footer={
            !chatSupported
              ? "This browser doesn't support notifications."
              : chatPermission === "denied"
                ? "Notifications are blocked for Knowly in this browser — allow them in your browser settings to turn them on."
                : "Notifications only arrive while Knowly is open in the background. Mentions only, by default — turn that off to be notified for every message."
          }
        >
          <ToggleRow
            icon={Bell}
            tint="--primary"
            label="Notify me about chat messages"
            hint={
              chatPrefs.enabled && chatPermission === "granted"
                ? "On — new messages notify you while Knowly is in the background"
                : !chatPrefs.enabled && chatPermission === "granted"
                  ? "Off — browser permission is granted, turn on to receive alerts"
                  : "Asks the browser for permission first"
            }
            checked={chatPrefs.enabled}
            onChange={(v) => void toggleChatNotifications(v)}
          />
          <div className={cn(!chatPrefs.enabled && "opacity-55")}>
            <ToggleRow
              icon={AtSign}
              tint="--accent"
              label="Only @mentions"
              hint="Off notifies you for every DM and group message"
              checked={chatPrefs.mentionsOnly}
              onChange={(v) => setChatPrefs({ mentionsOnly: v })}
            />
          </div>
          <div className="px-5 py-3">
            <ChatPushSetup />
          </div>
        </Group>

        <Group
          title="Privacy"
          footer="These control what this device sends to friends. They are stored on this device only. Turning one off never deletes anything already shared."
        >
          <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-2/60 px-5 py-3">
            <span className="flex items-center gap-2 text-[13px] font-medium">
              <ShieldCheck className="size-4 text-primary" aria-hidden /> Sharing from this device
            </span>
            <span className="chip font-mono tabular-nums">
              {
                [
                  privacyPrefs.showPresence,
                  privacyPrefs.sendTyping,
                  privacyPrefs.sendReadReceipts,
                  privacyPrefs.shareActivity,
                  privacyPrefs.joinLeagues,
                ].filter(Boolean).length
              }{" "}
              of 5 on
            </span>
          </div>
          <ToggleRow
            icon={Eye}
            tint="--primary"
            label="Show when I'm online"
            hint="Friends see a dot when you have chat open. Off makes you appear offline."
            checked={privacyPrefs.showPresence}
            onChange={(v) => setPrivacyPref({ showPresence: v })}
          />
          <ToggleRow
            icon={Keyboard}
            tint="--accent"
            label="Send typing indicators"
            hint="Friends see “typing…” while you write a message."
            checked={privacyPrefs.sendTyping}
            onChange={(v) => setPrivacyPref({ sendTyping: v })}
          />
          <ToggleRow
            icon={CheckCheck}
            tint="--success"
            label="Send read receipts"
            hint="Friends see “Seen” under messages you have read. Your own unread badges keep working either way."
            checked={privacyPrefs.sendReadReceipts}
            onChange={(v) => setPrivacyPref({ sendReadReceipts: v })}
          />
          <ToggleRow
            icon={Activity}
            tint="--warning"
            label="Share activity with friends"
            hint="Quiz results, streak milestones and level-ups appear in your friends' activity feed."
            checked={privacyPrefs.shareActivity}
            onChange={(v) => setPrivacyPref({ shareActivity: v })}
          />
          <ToggleRow
            icon={Trophy}
            tint="--destructive"
            label="Join weekly leagues"
            hint="Your weekly XP total is shared with friends in the league standings."
            checked={privacyPrefs.joinLeagues}
            onChange={(v) => setPrivacyPref({ joinLeagues: v })}
          />
        </Group>

        <Group
          title="Wallpaper"
          footer="Upload any image from this device. It is stored locally in this browser, kept separate from your study data."
        >
          <div className="flex items-center gap-3 px-5 py-3">
            <Tile icon={ImagePlus} tint="--accent" />
            <span className="flex-1 text-[15px]">
              {s.wallpaper ? "Current image" : "No wallpaper"}
            </span>
            <Button variant="outline" size="sm" onClick={() => wallpaperRef.current?.click()}>
              {s.wallpaper ? "Replace" : "Upload"}
            </Button>
            {s.wallpaper && (
              <Button variant="ghost" size="sm" onClick={() => setWallpaper(null)}>
                <X /> Remove
              </Button>
            )}
            <input
              ref={wallpaperRef}
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                try {
                  const next = await fileToWallpaperDataUrl(file);
                  setWallpaper(next);
                  toast.success("Wallpaper applied");
                } catch (err) {
                  toast.error((err as Error).message);
                }
              }}
            />
          </div>
          {wallpaperUrl && (
            <div className="space-y-3 px-5 py-4">
              <div className="anim-pop relative h-40 overflow-hidden rounded-xl border border-border">
                <img
                  src={wallpaperUrl}
                  alt="Your current Knowly wallpaper"
                  className="size-full object-cover"
                  style={{
                    opacity: s.wallpaperOpacity,
                    filter: `blur(${s.wallpaperBlur}px)`,
                  }}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[13px]">
                    <span>Opacity</span>
                    <span className="tabular-nums text-muted-foreground">
                      {Math.round(s.wallpaperOpacity * 100)}%
                    </span>
                  </div>
                  <Slider
                    aria-label="Opacity"
                    value={[s.wallpaperOpacity]}
                    min={0.05}
                    max={1}
                    step={0.05}
                    onValueChange={([v]) => set("wallpaperOpacity", v)}
                  />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[13px]">
                    <span>Blur</span>
                    <span className="tabular-nums text-muted-foreground">{s.wallpaperBlur}px</span>
                  </div>
                  <Slider
                    aria-label="Blur"
                    value={[s.wallpaperBlur]}
                    min={0}
                    max={24}
                    step={1}
                    onValueChange={([v]) => set("wallpaperBlur", v)}
                  />
                </div>
              </div>
            </div>
          )}
        </Group>

        <Group
          title="Sidebar navigation"
          footer="Choose which sections appear, rename them, and set their order. Hidden sections remain reachable again from here."
        >
          {s.sidebarGroups?.map((group, index, groups) => (
            <div key={group.id} className="flex items-center gap-2 px-5 py-3">
              <input
                aria-label={`Rename ${group.label} section`}
                value={group.label}
                maxLength={32}
                onChange={(event) =>
                  set(
                    "sidebarGroups",
                    groups.map((item) =>
                      item.id === group.id ? { ...item, label: event.target.value } : item,
                    ),
                  )
                }
                className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1.5 text-sm"
              />
              <Switch
                checked={group.visible}
                onCheckedChange={(visible) =>
                  set(
                    "sidebarGroups",
                    groups.map((item) => (item.id === group.id ? { ...item, visible } : item)),
                  )
                }
                aria-label={`Show ${group.label} section`}
              />
              <button
                type="button"
                aria-label={`Move ${group.label} section up`}
                disabled={index === 0}
                onClick={() => {
                  if (index === 0) return;
                  const next = [...groups];
                  [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
                  set("sidebarGroups", next);
                }}
                className="press grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface text-muted-foreground transition-paper hover:border-primary/40 hover:text-foreground disabled:opacity-30"
              >
                <ArrowUp className="size-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Move ${group.label} section down`}
                disabled={index === groups.length - 1}
                onClick={() => {
                  if (index === groups.length - 1) return;
                  const next = [...groups];
                  [next[index + 1], next[index]] = [next[index]!, next[index + 1]!];
                  set("sidebarGroups", next);
                }}
                className="press grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface text-muted-foreground transition-paper hover:border-primary/40 hover:text-foreground disabled:opacity-30"
              >
                <ArrowDown className="size-3.5" />
              </button>
            </div>
          ))}
          <div className="px-5 py-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                set(
                  "sidebarGroups",
                  DEFAULT_SIDEBAR_GROUPS.map((group) => ({ ...group })),
                )
              }
            >
              <RotateCcw className="size-3.5" /> Reset sidebar
            </Button>
          </div>
        </Group>

        <Group title="Appearance" footer="Density, type size and control size are yours to tune.">
          <AppearanceLab s={s} />
          <ThemePicker />
          <div className="px-5 py-4">
            <p className="mb-2 text-[15px]">Document theme</p>
            <DocumentThemePicker
              value={s.documentTheme ?? "classic"}
              onChange={(theme) => set("documentTheme", theme)}
            />
            <p className="mt-2 text-[12px] leading-5 text-muted-foreground">
              The shared interior theme for module and course reading — the same picker that lives
              on each module and lesson page, here for the whole app.
            </p>
          </div>
          <ToggleRow
            icon={Zap}
            tint="--chart-4"
            label="Potato Mode"
            hint="Barebones — no fancy graphics or animations"
            checked={s.potatoMode}
            onChange={(v) => set("potatoMode", v)}
          />
          <SliderBlock
            icon={Gauge}
            tint="--chart-4"
            label="Animation speed"
            value={`${s.animationSpeed.toFixed(2)}×`}
          >
            <Slider
              aria-label="Animation speed"
              value={[s.animationSpeed]}
              min={0.5}
              max={2}
              step={0.25}
              onValueChange={([v]) => set("animationSpeed", v)}
            />
          </SliderBlock>
          <SliderBlock
            icon={Type}
            tint="--chart-3"
            label="Font scale"
            value={`${s.fontScale.toFixed(2)}×`}
          >
            <Slider
              aria-label="Font scale"
              value={[s.fontScale]}
              min={0.85}
              max={1.3}
              step={0.05}
              onValueChange={([v]) => set("fontScale", v)}
            />
          </SliderBlock>
          <SliderBlock label="Corner radius" value={`${s.radius.toFixed(2)}rem`}>
            <Slider
              aria-label="Corner radius"
              value={[s.radius]}
              min={0}
              max={1.5}
              step={0.05}
              onValueChange={([v]) => set("radius", v)}
            />
          </SliderBlock>
          <Segmented
            label="Density"
            ariaLabel="Layout density"
            value={s.density}
            onChange={(v) => set("density", v)}
            options={[
              { value: "compact", label: "Compact" },
              { value: "cozy", label: "Cozy" },
              { value: "spacious", label: "Spacious" },
            ]}
          />
          <Segmented
            label="Button size"
            ariaLabel="Button size"
            value={s.buttonSize}
            onChange={(v) => set("buttonSize", v)}
            options={[
              { value: "sm", label: "Small" },
              { value: "default", label: "Medium" },
              { value: "lg", label: "Large" },
            ]}
          />
          <ToggleRow
            icon={BarChart3}
            tint="--chart-2"
            label="Show progress bars"
            hint="Dashboard, study sessions and quizzes"
            checked={s.showProgressBars}
            onChange={(v) => set("showProgressBars", v)}
          />
        </Group>

        <Group title="Accessibility">
          <ToggleRow
            icon={Eye}
            tint="--chart-4"
            label="Reduced motion"
            hint="Disable animations and transitions"
            checked={s.reducedMotion}
            onChange={(v) => set("reducedMotion", v)}
          />
          <ToggleRow
            icon={Contrast}
            tint="--foreground"
            label="High contrast"
            checked={s.highContrast}
            onChange={(v) => set("highContrast", v)}
          />
          <ToggleRow
            icon={Droplets}
            tint="--accent"
            label="Colorblind-safe palette"
            hint="Higher-contrast light and deep blue pair"
            checked={s.colorblindPalette}
            onChange={(v) => set("colorblindPalette", v)}
          />
          <ToggleRow
            icon={Keyboard}
            tint="--chart-5"
            label="Strong focus indicators"
            checked={s.focusIndicators}
            onChange={(v) => set("focusIndicators", v)}
          />
          <SliderBlock
            icon={Timer}
            tint="--warning"
            label="Timer multiplier"
            value={`${s.timerMultiplier.toFixed(1)}×`}
          >
            <Slider
              aria-label="Timer multiplier"
              value={[s.timerMultiplier]}
              min={0.5}
              max={3}
              step={0.5}
              onValueChange={([v]) => set("timerMultiplier", v)}
            />
          </SliderBlock>
        </Group>

        <Group title="Study">
          <ToggleRow
            icon={BookOpen}
            tint="--accent"
            label="Auto-reveal answers"
            checked={s.autoReveal}
            onChange={(v) => set("autoReveal", v)}
          />
          <ToggleRow
            icon={Shuffle}
            tint="--chart-3"
            label="Shuffle study order"
            checked={s.shuffleStudy}
            onChange={(v) => set("shuffleStudy", v)}
          />
          <ToggleRow
            icon={Lightbulb}
            tint="--warning"
            label="Show hints"
            hint="Applies to study sessions and quizzes"
            checked={s.showHints}
            onChange={(v) => set("showHints", v)}
          />
          <ToggleRow
            icon={ListChecks}
            tint="--chart-4"
            label="Show explanations"
            hint="Applies to study sessions and quizzes"
            checked={s.showExplanations}
            onChange={(v) => set("showExplanations", v)}
          />
        </Group>

        <Group
          title="Review scheduling"
          footer="Fine-tune how often forgotten cards come back. These settings change every screen where you review."
        >
          <SliderBlock
            icon={RotateCcw}
            tint="--accent"
            label="Second chance"
            value={`${s.srs.learningStepMinutes} min`}
            hint="How soon a forgotten card comes back."
          >
            <Slider
              aria-label="Second chance"
              value={[s.srs.learningStepMinutes]}
              min={1}
              max={60}
              step={1}
              onValueChange={([v]) => set("srs", { ...s.srs, learningStepMinutes: v })}
            />
          </SliderBlock>
          <SliderBlock
            icon={SlidersHorizontal}
            tint="--primary"
            label="Review pace"
            value={`${s.srs.intervalModifier.toFixed(2)}×`}
            hint="Make every review come back sooner or later (higher = further apart)."
          >
            <Slider
              aria-label="Review pace"
              value={[s.srs.intervalModifier]}
              min={0.5}
              max={2}
              step={0.05}
              onValueChange={([v]) => set("srs", { ...s.srs, intervalModifier: v })}
            />
          </SliderBlock>
          <SliderBlock
            icon={Zap}
            tint="--warning"
            label="“Easy” stretch"
            value={`${s.srs.easyBonus.toFixed(2)}×`}
            hint="When you say a card was “Easy”, its next review moves even further out."
          >
            <Slider
              aria-label="“Easy” stretch"
              value={[s.srs.easyBonus]}
              min={1}
              max={1.6}
              step={0.05}
              onValueChange={([v]) => set("srs", { ...s.srs, easyBonus: v })}
            />
          </SliderBlock>
          <SliderBlock
            icon={CalendarCheck}
            tint="--chart-5"
            label="Longest gap"
            value={`${s.srs.maxIntervalDays} days`}
            hint="No card waits longer than this many days."
          >
            <Slider
              aria-label="Longest gap"
              value={[s.srs.maxIntervalDays]}
              min={30}
              max={730}
              step={5}
              onValueChange={([v]) => set("srs", { ...s.srs, maxIntervalDays: v })}
            />
          </SliderBlock>
          <SliderBlock
            icon={Sprout}
            tint="--chart-3"
            label="New cards per review"
            value={`${s.srs.dailyNewCardCap ?? 20} cards`}
            hint="Daily Review does overdue reviews first, then at most this many brand-new cards — the rest wait for tomorrow."
          >
            <Slider
              aria-label="New cards per review"
              value={[s.srs.dailyNewCardCap ?? 20]}
              min={0}
              max={100}
              step={5}
              onValueChange={([v]) => set("srs", { ...s.srs, dailyNewCardCap: v })}
            />
          </SliderBlock>
        </Group>

        <Group title="Gamification">
          <ToggleRow
            icon={Trophy}
            tint="--warning"
            label="Earn XP"
            checked={s.xpEnabled}
            onChange={(v) => set("xpEnabled", v)}
          />
          <ToggleRow
            icon={Bell}
            tint="--destructive"
            label="Achievement popups"
            checked={s.achievementPopups}
            onChange={(v) => set("achievementPopups", v)}
          />
        </Group>

        <Group
          title="Offline & install"
          footer="The website and its installed version share the same local library. The desktop app keeps a separate local copy; use free account sync or a backup to move your data."
        >
          <div className="flex flex-wrap items-center gap-3 px-5 py-4">
            <Tile icon={HardDrive} tint="--success" />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-medium">
                {installed ? "Knowly is installed on this device" : "Use Knowly like an app"}
              </p>
              <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">
                {installed
                  ? "Your library stays on this device and is available offline."
                  : isIos
                    ? "Use your browser’s Share menu, then choose Add to Home Screen."
                    : canInstall
                      ? "Install Knowly for a focused window and offline access to your study workspace."
                      : "Install Knowly from your browser menu to use the offline app shell after your first visit."}
              </p>
            </div>
            {canInstall && !installed && <InstallAppButton />}
          </div>
        </Group>

        <Group
          title="Data & Storage"
          footer={`${state.decks.length} decks · ${state.courses.length} courses · ${state.history.length} sessions saved on this device. The full backup holds everything — notebooks, restore points, avatar and wallpaper — in one file.`}
        >
          <ActionRow
            icon={Download}
            tint="--success"
            label="Export full backup"
            hint="Everything in one file — decks, courses, progress, notebooks, restore points, avatar and wallpaper"
            onClick={() => void download()}
          />
          <ActionRow
            icon={Upload}
            tint="--primary"
            label="Import backup"
            hint="Bring back everything from a saved backup file — you'll see what's inside before it replaces your library"
            onClick={() => fileRef.current?.click()}
          />
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                await handleBackupFile(await file.text());
              } catch {
                toast.error("That backup file couldn't be read");
              }
              e.target.value = "";
            }}
          />
          {backupPreview && (
            <div className="space-y-2 px-5 py-4">
              <p className="text-[15px] font-medium">Restore this backup?</p>
              <p className="text-[13px] leading-5 text-muted-foreground">
                {describeBackupPreview(backupPreview.preview)}
              </p>
              <p className="text-[13px] leading-5 text-muted-foreground">
                Made{" "}
                {backupPreview.preview.createdAt
                  ? new Date(backupPreview.preview.createdAt).toLocaleString()
                  : "at an unknown time"}{" "}
                by Knowly {backupPreview.preview.appVersion}
                {backupPreview.preview.owner ? ` · ${backupPreview.preview.owner}` : ""} ·{" "}
                {backupPreview.preview.counts.courses} courses,{" "}
                {backupPreview.preview.counts.sessions} sessions,{" "}
                {backupPreview.preview.counts.restorePoints} restore points.
              </p>
              <div className="flex gap-2 pt-1">
                <Button
                  size="sm"
                  disabled={backupBusy}
                  onClick={() => void restorePreviewedBackup()}
                >
                  Replace my library
                </Button>
                <Button size="sm" variant="outline" onClick={() => setBackupPreview(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
          <div className="flex items-center gap-3 px-5 py-3">
            <Tile icon={Trash2} tint="--destructive" />
            <button
              type="button"
              onClick={() => setConfirmWipe(true)}
              className="flex-1 truncate text-left text-[15px] text-destructive hover:underline"
            >
              Erase all data
            </button>
          </div>
          <div className="space-y-2 px-5 py-4">
            <div className="flex items-center justify-between text-[13px]">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <HardDrive className="size-3.5" aria-hidden /> Space Knowly is using
              </span>
              <span className="font-mono font-medium tabular-nums">
                {usage ? formatBytes(usage.usedBytes) : "measuring…"}
                {usage?.quotaBytes ? ` of ${formatBytes(usage.quotaBytes)}` : ""}
              </span>
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label="Space Knowly is using"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={usage?.percent ?? undefined}
            >
              <div
                className={cn(
                  "h-full w-full origin-left rounded-full transition-transform duration-(--motion-standard)",
                  (usage?.percent ?? 0) >= 80 ? "bg-destructive" : "bg-primary",
                )}
                style={{
                  transform: `scaleX(${(usage?.percent ?? Math.min(100, ((usage?.usedBytes ?? 0) / 5_000_000) * 100)) / 100})`,
                }}
              />
            </div>
            {(usage?.percent ?? 0) >= 80 && (
              <p className="text-[13px] font-medium leading-5 text-destructive">
                Storage is over 80% full — save a backup, then prune old copies below.
              </p>
            )}
            {breakdown && (
              <dl className="space-y-1 pt-1 text-[13px]">
                {(
                  [
                    ["Library (decks, courses, progress)", breakdown.stateBytes],
                    ["Notebooks", breakdown.notebooksBytes],
                    ["Avatar", breakdown.avatarBytes],
                    ["Wallpaper", breakdown.wallpaperBytes],
                    ["Account snapshots", breakdown.snapshotBytes],
                    ["Recovery backups", breakdown.recoveryBackupBytes],
                    ["Everything else", breakdown.otherBytes],
                  ] as const
                ).map(([label, bytes]) => (
                  <div key={label} className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="font-mono font-medium tabular-nums">{formatBytes(bytes)}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="text-[13px] leading-5 text-muted-foreground">
                When Knowly runs out of room, it can&apos;t save new work — save a backup now and
                then to be safe.
              </p>
              <Button
                size="sm"
                variant="outline"
                disabled={pruning}
                onClick={() => void pruneStorage()}
              >
                {pruning ? "Pruning…" : "Prune old copies"}
              </Button>
            </div>
          </div>
        </Group>

        {isDevHatchEnabled() && secretRevealed && (
          <Group title="The Knowledge Attic">
            <div className="flex gap-3 px-5 py-5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <KeyRound className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">You found a secret hatch!</p>
                <p className="mt-1 text-sm leading-5 text-muted-foreground">
                  This local-only hatch loads a ready-to-explore sample profile. Set
                  VITE_DEV_HATCH_PASSWORD in your local environment first. This passphrase is
                  bundled into the development app, so it is only a speed bump—not production
                  security.
                </p>
                {s.developerMode && (
                  <p className="mt-2 text-xs font-medium text-primary">
                    Developer mode is active. Open the DEV panel to explore test tools.
                  </p>
                )}
                <form
                  onSubmit={answerDemoPassQuestion}
                  className="mt-3 flex flex-col gap-2 sm:flex-row"
                >
                  <Input
                    value={demoPassAnswer}
                    onChange={(event) => {
                      setDemoPassAnswer(event.target.value);
                      setDemoPassError("");
                    }}
                    aria-label="Local developer passphrase"
                    placeholder="Local dev passphrase"
                    type="password"
                    autoComplete="new-password"
                  />
                  <Button type="submit" disabled={!demoPassAnswer.trim() || !devHatchPassword}>
                    <KeyRound />
                    Unlock
                  </Button>
                </form>
                {!devHatchPassword && (
                  <p className="mt-2 text-sm text-muted-foreground">
                    No passphrase is set in this build, so unlocking is off — set
                    VITE_DEV_HATCH_PASSWORD in your local environment first.
                  </p>
                )}
                {demoPassError && (
                  <p role="alert" className="mt-2 text-sm text-destructive">
                    {demoPassError}
                  </p>
                )}
              </div>
            </div>
          </Group>
        )}

        <Group title="About">
          <div className="px-5 py-4 space-y-3">
            <div>
              <p className="text-[13px] text-muted-foreground mb-1">Version</p>
              {isDevHatchEnabled() ? (
                <button
                  type="button"
                  aria-label="Knowly version"
                  onClick={() => {
                    if (versionTaps >= 6) {
                      setVersionTaps(0);
                      setSecretRevealed(true);
                      toast.success("Lucky seven! You found a secret hatch.");
                    } else {
                      setVersionTaps((count) => count + 1);
                    }
                  }}
                  className="rounded-sm font-mono text-[15px] font-medium tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {__KNOWLY_VERSION__}
                </button>
              ) : (
                <p className="font-mono text-[15px] font-medium tabular-nums">
                  {__KNOWLY_VERSION__}
                </p>
              )}
            </div>
            <div>
              <p className="text-[13px] text-muted-foreground mb-1">About Knowly</p>
              <p className="text-[13px] leading-5">
                Knowly is a study workspace designed to make learning personal and effective. Your
                library lives on this device; signing in syncs a private copy to your account, and
                social features share only what you choose with friends. No ads, no analytics.
              </p>
            </div>
            <div>
              <p className="text-[13px] text-muted-foreground mb-1">Made with love</p>
              <p className="text-[13px] leading-5">
                Made with love by Frederic Liam De Guzman, for the kind students of the School of
                Our Lady of La Salette. To God be all the glory!
              </p>
            </div>
            <div>
              <p className="text-[13px] text-muted-foreground mb-1">Privacy, terms and license</p>
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] leading-5">
                <Link to="/privacy" className="underline underline-offset-2">
                  Privacy policy
                </Link>
                <Link to="/terms" className="underline underline-offset-2">
                  Terms of service
                </Link>
                <a
                  href="https://creativecommons.org/licenses/by-nc-sa/4.0/"
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-2"
                >
                  CC BY-NC-SA 4.0 license
                </a>
                <a
                  href="https://github.com/FrxdWasHere/knowly"
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-2"
                >
                  Source code
                </a>
              </p>
            </div>
          </div>
        </Group>

        <div className="px-5 py-3 text-center">
          <p className="text-[13px] text-muted-foreground">
            Knowly · study workspace · local-first, free for everyone
          </p>
        </div>
      </div>

      <AlertDialog open={confirmResetSettings} onOpenChange={setConfirmResetSettings}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset all settings?</AlertDialogTitle>
            <AlertDialogDescription>
              Your appearance, study, review and sidebar settings go back to their defaults. Your
              decks, courses, notes and progress are untouched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep my settings</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                resetSettings();
                toast.success("Settings reset to defaults");
              }}
            >
              Reset settings
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmWipe} onOpenChange={setConfirmWipe}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Erase all Knowly data on this device?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes your decks, courses, modules, progress, history and settings from this
              device. This can’t be undone — export a backup first if you want to keep anything.
              {hasCloudCopy
                ? " You’re signed in and have a cloud copy: choose whether it survives. Erasing this device only keeps it (and your notebooks on this device), so you can sign in elsewhere and get it back. Erasing everywhere also deletes your notebooks and every saved copy on this device."
                : " Your notebooks and every saved copy on this device are deleted too."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep my data</AlertDialogCancel>
            {hasCloudCopy ? (
              <>
                <AlertDialogAction
                  onClick={() => {
                    void eraseThisDeviceOnly();
                  }}
                >
                  Erase this device only
                </AlertDialogAction>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={() => {
                    void eraseEverywhere();
                  }}
                >
                  Erase everywhere
                </AlertDialogAction>
              </>
            ) : (
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => {
                  resetAll();
                  exitDemoSession();
                  void eraseLocalCopies(true).then((ok) => {
                    if (ok) toast.success("All data erased");
                  });
                }}
              >
                Erase everything
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmDemoLoad} onOpenChange={setConfirmDemoLoad}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace your profile with the demo?</AlertDialogTitle>
            <AlertDialogDescription>
              This replaces your local library, courses, settings, progress, and study history with
              the demo profile. Notebooks are stored separately and will remain. This can’t be
              undone, so export a backup first if you want to keep your current profile.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep my profile</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={replaceWithDemoProfile}
            >
              Replace with demo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Avatar crop dialog */}
      <AvatarCropDialog
        open={cropDialogOpen}
        onOpenChange={setCropDialogOpen}
        imageUrl={pendingCropImage || ""}
        onCropComplete={(croppedDataUrl) => {
          setAvatar(croppedDataUrl);
          toast.success("Avatar updated");
        }}
        onCancel={() => {
          setPendingCropImage(null);
        }}
      />
    </div>
  );
}

import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  FileDown,
  HardDrive,
  History,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PaperTexture } from "@/components/paper-texture";
import { NOINDEX_META } from "@/lib/site-metadata";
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
import { useAuth } from "@/store/auth-context";
import { useCloudSync } from "@/store/cloud-sync-context";
import { useKnowly } from "@/store/knowly";
import { syncProfileFromSettings } from "@/lib/social";
import type { LocalSnapshotMeta, RecoveryBackupMeta } from "@/store/cloud-sync";
import { resolveBackNavigation } from "@/lib/back-navigation";
import { downloadOrShare } from "@/lib/download-or-share";
import {
  deleteStoredCopy,
  listKnownAccounts,
  listStoredCopies,
  signOutEverywhere,
  type KnownAccount,
  type StoredCopy,
} from "@/lib/account-devices";
import { formatBytes } from "@/lib/storage-usage";
import { deleteMyAccount } from "@/lib/account-deletion";
import { toast } from "sonner";
import { hasPendingProfileSync, retryQueuedProfileSyncs } from "@/lib/profile-sync-queue";
import { upsertMyProfile } from "@/lib/social";

export const Route = createFileRoute("/account")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Account & sync — Knowly" },
      {
        name: "description",
        content: "Manage your Knowly account, cloud sync, and your data.",
      },
      NOINDEX_META,
    ],
  }),
  component: AccountPage,
});

type Confirmation = "upload" | "restore" | "recovery" | "sign-out-everywhere" | null;

function AccountPage() {
  const { configured, loading: authLoading, user, signOut } = useAuth();
  const {
    status,
    hasCloudCopy,
    updatedAt,
    error,
    notice,
    uploadThisDevice,
    restoreFromCloud,
    downloadCloudBackup,
    listRecoveryBackups,
    restoreRecoveryBackup,
    listLocalSnapshots,
    deleteLocalSnapshot,
    retry,
  } = useCloudSync();
  const { state, exportState, updateSettings } = useKnowly();
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [recoveryBackups, setRecoveryBackups] = useState<RecoveryBackupMeta[]>([]);
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  // Item 143: what this device stores for the account, and which
  // accounts it has seen. Item 144: whether a profile sync is queued.
  const [storedCopies, setStoredCopies] = useState<StoredCopy[]>([]);
  const [storedLoading, setStoredLoading] = useState(false);
  const [knownAccounts, setKnownAccounts] = useState<KnownAccount[]>([]);
  const [profileSyncPending, setProfileSyncPending] = useState(false);
  const [profileSyncBusy, setProfileSyncBusy] = useState(false);
  const [localSnapshots, setLocalSnapshots] = useState<LocalSnapshotMeta[]>([]);
  const [localSnapshotsLoading, setLocalSnapshotsLoading] = useState(false);
  const router = useRouter();
  const navigate = useNavigate();

  const refreshRecoveryBackups = useCallback(async () => {
    if (!user) {
      setRecoveryBackups([]);
      return;
    }
    setRecoveryLoading(true);
    try {
      setRecoveryBackups(await listRecoveryBackups());
    } catch {
      setRecoveryBackups([]);
    } finally {
      setRecoveryLoading(false);
    }
  }, [user, listRecoveryBackups]);

  useEffect(() => {
    void refreshRecoveryBackups();
  }, [refreshRecoveryBackups]);

  const refreshStoredCopies = useCallback(async () => {
    if (!user) {
      setStoredCopies([]);
      setKnownAccounts([]);
      return;
    }
    setStoredLoading(true);
    try {
      setStoredCopies(await listStoredCopies(user.id));
    } catch {
      setStoredCopies([]);
    } finally {
      setStoredLoading(false);
    }
    setKnownAccounts(listKnownAccounts());
  }, [user]);

  useEffect(() => {
    void refreshStoredCopies();
  }, [refreshStoredCopies]);

  // Item 144: a profile sync queued while offline retries when this
  // page opens; while anything is queued the page says so.
  useEffect(() => {
    if (!user) return;
    if (!hasPendingProfileSync()) {
      setProfileSyncPending(false);
      return;
    }
    setProfileSyncPending(true);
    void (async () => {
      const remaining = await retryQueuedProfileSyncs(
        async (entry) => (await upsertMyProfile(entry.fields)).ok,
      );
      setProfileSyncPending(remaining > 0);
    })();
  }, [user]);

  const retryProfileSync = async () => {
    setProfileSyncBusy(true);
    try {
      const remaining = await retryQueuedProfileSyncs(
        async (entry) => (await upsertMyProfile(entry.fields)).ok,
      );
      setProfileSyncPending(remaining > 0);
    } finally {
      setProfileSyncBusy(false);
    }
  };

  // Item 104: stashed per-account copies on this device. They exist so
  // switching accounts restores a library without re-downloading — but
  // they used to accumulate forever, including other people's libraries
  // on shared devices. List them here so each one can be deleted; the
  // account's cloud copy is untouched, so deleting one only means that
  // account re-downloads on its next sign-in.
  const refreshLocalSnapshots = useCallback(async () => {
    setLocalSnapshotsLoading(true);
    try {
      setLocalSnapshots(await listLocalSnapshots());
    } catch {
      setLocalSnapshots([]);
    } finally {
      setLocalSnapshotsLoading(false);
    }
  }, [listLocalSnapshots]);

  useEffect(() => {
    void refreshLocalSnapshots();
  }, [refreshLocalSnapshots]);

  // Bug-bash-1 bug 7: return to the last page in router history instead of
  // a fixed location. canGoBack() is false when the user landed directly
  // on this page (no previous in-app entry), in which case /dashboard is
  // the fallback. This uses the router's own history index rather than
  // window.history.length, so "back" never ejects the user from the app
  // to whatever site they came from before Knowly.
  const goBackToKnowly = () => {
    const target = resolveBackNavigation(router.history.canGoBack());
    if (target.kind === "back") {
      router.history.back();
    } else {
      void navigate({ to: target.to });
    }
  };

  const run = async (action: () => Promise<void>) => {
    setActionError("");
    setBusy(true);
    try {
      await action();
    } catch (syncError) {
      setActionError(syncError instanceof Error ? syncError.message : "The sync action failed.");
    } finally {
      setBusy(false);
      setConfirmation(null);
    }
  };

  const downloadLocalBackup = () => {
    const blob = new Blob([exportState()], { type: "application/json" });
    void downloadOrShare(blob, `knowly-local-backup-${new Date().toISOString().slice(0, 10)}.json`);
  };

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="relative min-h-screen overflow-x-clip bg-background"
    >
      <PaperTexture calm={state.settings.potatoMode || state.settings.reducedMotion} fixed />
      <div className="relative mx-auto grid w-full max-w-3xl content-start gap-5 px-5 py-8 sm:px-8 sm:py-12">
        <button
          type="button"
          onClick={goBackToKnowly}
          className="press inline-flex min-h-11 w-fit items-center gap-2 rounded-full px-3 text-sm font-semibold text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4" /> Back to Knowly
        </button>

        <section className="panel anim-fade-up space-y-6 p-6 sm:p-8">
          <div className="flex items-start gap-3">
            <span className="icon-tile size-12 shrink-0 bg-primary/10">
              <Cloud className="size-5 text-primary" />
            </span>
            <div className="min-w-0">
              <p className="eyebrow">Account</p>
              <h1 className="mt-1.5 font-display text-[28px] font-bold leading-tight tracking-tight">
                Account & cloud sync
              </h1>
              <p className="mt-1 break-all text-sm text-muted-foreground">
                {user
                  ? `Signed in as ${user.email ?? "Email account"}`
                  : "Manage your Knowly account and cloud copy."}
              </p>
            </div>
          </div>

          {authLoading || status === "checking" ? (
            <div className="flex items-center gap-3 text-sm text-muted-foreground" role="status">
              <span className="size-5 animate-spin rounded-full border-2 border-border border-t-primary" />
              Checking your account and cloud copy…
            </div>
          ) : !configured ? (
            <div className="space-y-4">
              <p
                role="alert"
                className="rounded-2xl border border-warning/50 bg-warning/10 p-4 text-sm leading-6"
              >
                Supabase isn’t configured for this build, so cloud sync is unavailable here. Your
                local workspace still works on this device.
              </p>
              <div className="flex flex-wrap gap-3">
                <Button asChild className="press">
                  <Link to="/dashboard">Continue locally</Link>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="press"
                  onClick={downloadLocalBackup}
                >
                  <FileDown /> Save this device’s backup
                </Button>
                <Button asChild variant="ghost" className="press">
                  <Link to="/login">Demo and local options</Link>
                </Button>
              </div>
            </div>
          ) : !user ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Sign in to keep this device in step with your account.
              </p>
              <Button asChild className="press">
                <Link to="/login">Sign in</Link>
              </Button>
            </div>
          ) : (
            <>
              <div className="panel-quiet p-5 sm:p-6">
                <dl className="mb-5 grid grid-cols-3 gap-4">
                  {[
                    { label: "Decks on this device", value: state.decks.length },
                    { label: "Courses", value: state.courses.length },
                    { label: "Study sessions", value: state.history.length },
                  ].map((stat) => (
                    <div key={stat.label} className="min-w-0">
                      <dt className="kpi-label truncate">{stat.label}</dt>
                      <dd className="kpi-value mt-1">{stat.value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="flex items-center gap-2 font-semibold">
                  {status === "synced" ? (
                    <CheckCircle2 className="size-4 text-success" />
                  ) : status === "error" ? (
                    <AlertTriangle className="size-4 text-destructive" />
                  ) : (
                    <RefreshCw className="size-4 animate-spin text-muted-foreground" />
                  )}
                  {status === "synced"
                    ? "This device is in sync"
                    : status === "syncing"
                      ? "Syncing…"
                      : status === "error"
                        ? "Sync needs attention"
                        : "Waiting for the cloud copy…"}
                </p>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  {status === "synced"
                    ? "Decks, courses, modules, progress, study history, settings, notebooks, wallpapers and your profile photo all save to your account automatically."
                    : status === "syncing"
                      ? "Keep this page open until the operation finishes."
                      : status === "error"
                        ? "Use Retry, or check your connection. A local recovery copy is saved before anything is replaced."
                        : "Knowly is reading the copy stored in your account."}
                </p>
                {updatedAt && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Cloud copy last updated: {new Date(updatedAt).toLocaleString()}
                  </p>
                )}
                {notice && status === "synced" && (
                  <p className="mt-2 text-xs font-medium text-primary" role="status">
                    {notice}
                  </p>
                )}
              </div>

              {(error || actionError) && (
                <p
                  role="alert"
                  className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3.5 text-sm leading-6 text-destructive"
                >
                  {actionError || error}
                </p>
              )}

              {(profileSyncPending || state.settings.profileSyncPending) && (
                <div
                  role="alert"
                  className="rounded-2xl border border-warning/50 bg-warning/10 p-5"
                >
                  <p className="text-sm font-semibold">Your profile hasn&apos;t synced yet</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    Knowly couldn&apos;t save your profile when you finished onboarding — usually
                    because you were offline — so friends and leagues may see a blank profile until
                    it syncs.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    disabled={busy || profileSyncBusy}
                    onClick={() =>
                      void run(async () => {
                        // Item 144: retry the queued sync first; item 97:
                        // then retry the flag-based sync and clear the flag
                        // only once the profile actually lands.
                        await retryProfileSync();
                        const result = await syncProfileFromSettings(
                          state.settings,
                          state.onboardingComplete,
                        );
                        if (!result.ok) throw new Error(result.message);
                        updateSettings({ profileSyncPending: false });
                      })
                    }
                  >
                    <RefreshCw /> Retry profile sync
                  </Button>
                </div>
              )}

              <div className="space-y-4 border-t border-border pt-6">
                <div className="flex flex-wrap gap-3">
                  {status === "error" && (
                    <Button variant="outline" onClick={retry} disabled={busy}>
                      <RefreshCw /> Retry
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    onClick={() => setConfirmation("restore")}
                    disabled={busy}
                  >
                    <CloudDownload /> Load cloud copy
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => setConfirmation("upload")}
                    disabled={busy}
                  >
                    <CloudUpload /> Sync this device up
                  </Button>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  This device follows your account automatically. Use “Sync this device up” only
                  when you want the library on this device to replace the cloud copy. “Load cloud
                  copy” replaces this device with the copy stored in your account. A recovery backup
                  is saved locally before either.
                </p>
              </div>

              <div className="flex flex-wrap gap-2 border-t border-border pt-6">
                <Button variant="ghost" onClick={downloadLocalBackup}>
                  <FileDown /> Save this device’s backup
                </Button>
                {hasCloudCopy && (
                  <Button variant="ghost" onClick={downloadCloudBackup}>
                    <FileDown /> Save cloud backup
                  </Button>
                )}
              </div>

              <div className="space-y-4 border-t border-border pt-6">
                <div className="flex items-center gap-3">
                  <span className="icon-tile size-9 bg-primary/10 text-primary">
                    <History className="size-4" aria-hidden="true" />
                  </span>
                  <h2 className="font-display text-lg font-semibold">Recovery backups</h2>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Before your library is ever replaced — by “Load cloud copy” or a sync from another
                  device — the library on this device is saved here first. Restoring one replaces
                  this device and your cloud copy with it. Only the two most recent backups are
                  kept.
                </p>
                {recoveryLoading ? (
                  <p className="text-sm text-muted-foreground" role="status">
                    Loading recovery backups…
                  </p>
                ) : recoveryBackups.length === 0 ? (
                  <p className="empty-state text-sm">
                    No recovery backups saved on this device yet.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {recoveryBackups.map((backup) => (
                      <li
                        key={backup.key}
                        className="panel-quiet flex flex-wrap items-center justify-between gap-3 p-4"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">
                            {new Date(backup.createdAt).toLocaleString()}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {backup.deckCount === null
                              ? "Library size unknown — this backup may be damaged"
                              : `${backup.deckCount} decks · ${backup.courseCount ?? 0} courses · ${backup.sessionCount ?? 0} study sessions`}
                          </p>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setRecoveryKey(backup.key);
                            setConfirmation("recovery");
                          }}
                          disabled={busy}
                        >
                          Restore
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-4 border-t border-border pt-6">
                <div className="flex items-center gap-3">
                  <span className="icon-tile size-9 bg-primary/10 text-primary">
                    <HardDrive className="size-4" aria-hidden="true" />
                  </span>
                  <h2 className="font-display text-lg font-semibold">
                    Devices &amp; stored copies
                  </h2>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  What this device keeps for your account: the local snapshot (your library as this
                  device last saw it) and recovery backups. Delete a copy to free space — the cloud
                  copy is never touched by deleting here.
                </p>
                {knownAccounts.length > 0 && (
                  <ul className="space-y-2">
                    {knownAccounts.map((account) => (
                      <li
                        key={account.userId}
                        className="panel-quiet flex flex-wrap items-center justify-between gap-3 p-4"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">
                            {account.userId === user?.id
                              ? "This account"
                              : `Account …${account.userId.slice(-8)}`}
                            {account.isActive && (
                              <span className="chip ml-2 border-primary/30 bg-primary/10 text-primary">
                                This device
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {account.lastSeenAt
                              ? `Last seen ${new Date(account.lastSeenAt).toLocaleString()}`
                              : "Never synced from this device"}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {storedLoading ? (
                  <p className="text-sm text-muted-foreground" role="status">
                    Loading stored copies…
                  </p>
                ) : storedCopies.length === 0 ? (
                  <p className="empty-state text-sm">
                    Nothing stored for this account on this device yet.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {storedCopies.map((copy) => (
                      <li
                        key={copy.key}
                        className="panel-quiet flex flex-wrap items-center justify-between gap-3 p-4"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">
                            {copy.kind === "local-snapshot" ? "Local snapshot" : "Recovery backup"}
                            {copy.createdAt > 0 && (
                              <span className="font-normal text-muted-foreground">
                                {" "}
                                · {new Date(copy.createdAt).toLocaleString()}
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {copy.deckCount === null
                              ? "Library size unknown — this copy may be damaged"
                              : `${copy.deckCount} decks · ${copy.courseCount ?? 0} courses · ${copy.sessionCount ?? 0} study sessions`}
                            {copy.sizeBytes !== null && ` · ${formatBytes(copy.sizeBytes)}`}
                          </p>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            void (async () => {
                              await deleteStoredCopy(copy.key);
                              await refreshStoredCopies();
                              await refreshRecoveryBackups();
                            })()
                          }
                          disabled={busy}
                        >
                          <Trash2 className="size-4" /> Delete
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                {/* Item 104: stashed copies from OTHER accounts on this
                  device. The current account's snapshot is already listed
                  above (item 143), so only other accounts show here —
                  deleting one just means that account re-downloads on its
                  next sign-in; its cloud copy is untouched. */}
                {localSnapshotsLoading ? (
                  <p className="text-sm text-muted-foreground" role="status">
                    Loading stored copies…
                  </p>
                ) : (
                  localSnapshots.filter((snapshot) => snapshot.userId !== user?.id).length > 0 && (
                    <div className="space-y-2 border-t border-border pt-3">
                      <h3 className="text-sm font-semibold">Other accounts on this device</h3>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        When you switch accounts, the outgoing library is stashed here so switching
                        back restores it without re-downloading.
                      </p>
                      <ul className="space-y-2">
                        {localSnapshots
                          .filter((snapshot) => snapshot.userId !== user?.id)
                          .map((snapshot) => (
                            <li
                              key={snapshot.userId}
                              className="panel-quiet flex flex-wrap items-center justify-between gap-3 p-4"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold">
                                  Account {snapshot.userId.slice(0, 8)}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {snapshot.deckCount === null
                                    ? "Library size unknown — this copy may be damaged"
                                    : `${snapshot.deckCount} decks · ${snapshot.courseCount ?? 0} courses` +
                                      (snapshot.byteSize === null
                                        ? ""
                                        : ` · ${(snapshot.byteSize / 1024).toFixed(0)} KB`)}
                                </p>
                              </div>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  void run(async () => {
                                    await deleteLocalSnapshot(snapshot.userId);
                                    await refreshLocalSnapshots();
                                  })
                                }
                                disabled={busy}
                              >
                                Delete
                              </Button>
                            </li>
                          ))}
                      </ul>
                    </div>
                  )
                )}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button
                    variant="outline"
                    onClick={() => setConfirmation("sign-out-everywhere")}
                    disabled={busy}
                  >
                    <ShieldCheck className="size-4" /> Sign out everywhere
                  </Button>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Ends your session on every device, including this one. Use it when a device is
                    lost or shared.
                  </p>
                </div>
              </div>

              <div className="border-t border-border pt-6">
                <Button
                  variant="ghost"
                  onClick={() => void run(signOut)}
                  disabled={busy}
                  className="text-muted-foreground"
                >
                  <LogOut /> Sign out
                </Button>
              </div>

              <div className="panel-outline border-destructive/40 bg-destructive/5 p-5 sm:p-6">
                <p className="font-display text-base font-semibold text-destructive">
                  Delete account
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Permanently deletes your sign-in, synced library, profile, friendships, chat
                  messages you sent, activity, league entries, published decks and share links. Your
                  library on this device stays unless you erase it in Settings. Export a backup
                  first if you want to keep anything. This cannot be undone.
                </p>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => setConfirmDeleteAccount(true)}
                  className="mt-3 border-destructive/50 text-destructive hover:bg-destructive/10"
                >
                  <Trash2 className="size-4" /> Delete my account
                </Button>
              </div>
            </>
          )}
        </section>

        <AlertDialog
          open={confirmation !== null}
          onOpenChange={(open) => {
            if (!open) {
              setConfirmation(null);
              setRecoveryKey(null);
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {confirmation === "upload"
                  ? "Replace the cloud copy?"
                  : confirmation === "recovery"
                    ? "Restore this recovery backup?"
                    : confirmation === "sign-out-everywhere"
                      ? "Sign out everywhere?"
                      : "Load the cloud copy?"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {confirmation === "upload"
                  ? "Everything stored under your account will be replaced with the decks, courses, notes and settings from this device."
                  : confirmation === "recovery"
                    ? "Everything on this device and in your cloud copy will be replaced with the library saved in this backup."
                    : confirmation === "sign-out-everywhere"
                      ? "Your session ends on every device, including this one. Your library stays saved on each device — signing back in restores the cloud copy."
                      : "Everything on this device will be replaced with the copy stored under your account. Your current device data is saved as a recovery backup first."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  if (confirmation === "recovery" && recoveryKey) {
                    void run(async () => {
                      await restoreRecoveryBackup(recoveryKey);
                      await refreshRecoveryBackups();
                    });
                  } else if (confirmation === "sign-out-everywhere") {
                    void run(async () => {
                      await signOutEverywhere();
                    });
                  } else {
                    void run(confirmation === "upload" ? uploadThisDevice : restoreFromCloud);
                  }
                }}
              >
                {confirmation === "upload"
                  ? "Replace cloud copy"
                  : confirmation === "recovery"
                    ? "Restore backup"
                    : confirmation === "sign-out-everywhere"
                      ? "Sign out everywhere"
                      : "Load cloud copy"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <AlertDialog open={confirmDeleteAccount} onOpenChange={setConfirmDeleteAccount}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete your Knowly account?</AlertDialogTitle>
              <AlertDialogDescription>
                This permanently deletes your sign-in, synced library, profile, friendships, chat
                messages you sent, activity, league entries, published decks and share links from
                Knowly's server. Copies other people already made cannot be recalled. Your library
                on this device is not erased. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep my account</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => {
                  void run(async () => {
                    const result = await deleteMyAccount();
                    if (!result.ok) {
                      toast.error(result.message);
                      return;
                    }
                    toast.success("Your account and server data were deleted");
                    await signOut();
                    void navigate({ to: "/login" });
                  });
                }}
              >
                Delete my account
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </main>
  );
}

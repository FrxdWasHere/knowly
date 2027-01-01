import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AlertTriangle, Camera, Download, Upload, RotateCcw, Trash2 } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  useKnowly,
  normalizeState,
  loadCorruptState,
  recoverCorruptState,
  discardCorruptState,
  type CorruptStateInfo,
  withoutDeviceLocalSettings,
} from "@/store/knowly";
import { saveAvatar } from "@/lib/avatar-store";
import { saveWallpaper } from "@/lib/wallpaper-store";
import { createId } from "@/lib/id";
import { loadRestorePoints, saveRestorePoints, type RestorePoint } from "@/lib/cloud-local-content";
import { downloadOrShare } from "@/lib/download-or-share";
import type { AppState } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/snapshots")({
  head: () => ({
    meta: [
      { title: "Snapshots & Backup — Protect Your Library | Knowly" },
      {
        name: "description",
        content:
          "Save point-in-time snapshots of your library and restore any of them in one click. Snapshots sync to your account when signed in.",
      },
      { property: "og:title", content: "Snapshots & Backup — Knowly" },
      {
        property: "og:description",
        content: "One-click snapshots, restore and downloadable backups.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <AppPage>
      <SnapshotsPage />
    </AppPage>
  ),
});

function fmt(ts: number) {
  return new Date(ts).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Potato Mode is device-local: it must not ride along in any snapshot —
 * not one taken now, not an existing one re-saved or downloaded, and not
 * an imported backup. Strip it from every restore point that is written
 * or exported from this page.
 */
function stripDeviceSettings(snap: RestorePoint): RestorePoint {
  if (!snap.data?.settings || !("potatoMode" in snap.data.settings)) return snap;
  return { ...snap, data: withoutDeviceLocalSettings(snap.data) };
}

function SnapshotsPage() {
  const { state, setState, loadFailed, acknowledgeLoadFailure } = useKnowly();
  const [snapshots, setSnapshots] = useState<RestorePoint[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Report item #84: the quarantined corrupt library, when one exists.
  const [corrupt, setCorrupt] = useState<CorruptStateInfo | null>(null);
  const [recoverBusy, setRecoverBusy] = useState(false);

  useEffect(() => {
    setSnapshots(loadRestorePoints());
    setLoaded(true);
    void loadCorruptState().then((info) => {
      if (info) setCorrupt(info);
    });
  }, []);

  const cardCount = useMemo(
    () => state.decks.reduce((n, d) => n + d.questions.length, 0),
    [state.decks],
  );

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3000);
  };

  const take = () => {
    const snap: RestorePoint = {
      id: createId("snap"),
      label: `${state.decks.length} decks · ${cardCount} cards`,
      createdAt: Date.now(),
      deckCount: state.decks.length,
      cardCount,
      data: withoutDeviceLocalSettings(state),
    };
    const list = [snap, ...loadRestorePoints().map(stripDeviceSettings)].slice(0, 20);
    // Item #85: the save can fail when localStorage is full — offer the
    // download fallback instead of crashing.
    if (!saveRestorePoints(list)) {
      flash("Restore point too large to save locally — download a backup file instead.");
      return;
    }
    setSnapshots(list);
    flash("Restore point saved.");
  };

  const restore = (snap: RestorePoint) => {
    // Route through the same normalization/migration as import — a restore
    // point taken on an old version must not land verbatim and crash pages
    // that expect newer collections.
    const next = normalizeState(snap.data);
    setState((current) => ({
      ...next,
      settings: {
        ...next.settings,
        developerMode: current.settings.developerMode,
        // Potato Mode is device-local: restoring a snapshot must never
        // re-apply the value it was taken with. This device's stands.
        potatoMode: current.settings.potatoMode,
      },
    }));
    // Item 103: the avatar and wallpaper live in IndexedDB, not the state
    // blob — sync them to the restored values (or clear them when the
    // snapshot has none), exactly as importState does, or the old ones
    // resurrect on the next reload.
    void saveWallpaper(next.settings.wallpaper ?? null);
    void saveAvatar(next.settings.avatarImage ?? null);
    // Restoring is the user's confirmation to replace the (possibly
    // quarantined) blob — re-enable the autosave.
    acknowledgeLoadFailure();
    flash("Library restored.");
  };

  const remove = (id: string) => {
    const list = loadRestorePoints()
      .filter((s) => s.id !== id)
      .map(stripDeviceSettings);
    if (!saveRestorePoints(list)) {
      flash("Could not update snapshots — storage is full. Download a backup file instead.");
      return;
    }
    setSnapshots(list);
  };

  /**
   * Report item #84: try to recover the quarantined corrupt copy. The blob
   * is run through the same per-item repair as a normal load, and the
   * result reports how many items were dropped. A recovered library
   * replaces the current (empty fallback) state and re-enables the
   * autosave, exactly like restoring a snapshot; the quarantine is
   * cleared so the copy doesn't linger.
   */
  const recoverCorrupt = async () => {
    if (!corrupt) return;
    setRecoverBusy(true);
    try {
      const result = recoverCorruptState(corrupt.raw);
      if (!result.ok || !result.state) {
        flash(result.reason ?? "That copy could not be recovered.");
        return;
      }
      const recovered = result.state;
      setState((current) => ({
        ...recovered,
        settings: {
          ...recovered.settings,
          developerMode: current.settings.developerMode,
          potatoMode: current.settings.potatoMode,
        },
      }));
      await discardCorruptState();
      setCorrupt(null);
      acknowledgeLoadFailure();
      const droppedTotal = Object.values(result.dropped ?? {}).reduce((n, c) => n + c, 0);
      flash(
        droppedTotal > 0
          ? `Preserved copy recovered — ${droppedTotal} item${droppedTotal === 1 ? "" : "s"} couldn't be repaired and were skipped.`
          : "Preserved copy recovered.",
      );
    } finally {
      setRecoverBusy(false);
    }
  };

  const discardCorrupt = async () => {
    await discardCorruptState();
    setCorrupt(null);
    flash("Preserved copy discarded.");
  };

  const download = (snap: RestorePoint) => {
    // Export boundary: an existing snapshot taken before Potato Mode went
    // device-local may still carry it — never write it into a backup file.
    const blob = new Blob([JSON.stringify(stripDeviceSettings(snap).data, null, 2)], {
      type: "application/json",
    });
    void downloadOrShare(
      blob,
      `knowly-backup-${new Date(snap.createdAt).toISOString().slice(0, 10)}.json`,
    );
  };

  const uploadFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as AppState;
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.decks)) {
        flash("That file does not look like a Knowly backup.");
        return;
      }
      // Normalize the uploaded backup the same way an import does, so a
      // malformed deck or an explicit-null collection can't brick the
      // snapshot it becomes.
      const data = withoutDeviceLocalSettings(normalizeState(parsed));
      const snap: RestorePoint = {
        id: createId("snap"),
        label: `Imported · ${data.decks.length} decks`,
        createdAt: Date.now(),
        deckCount: data.decks.length,
        cardCount: data.decks.reduce((n, d) => n + d.questions.length, 0),
        data,
      };
      const list = [snap, ...loadRestorePoints().map(stripDeviceSettings)].slice(0, 20);
      if (!saveRestorePoints(list)) {
        flash("Backup too large to save locally — download a backup file instead.");
        return;
      }
      setSnapshots(list);
      flash("Backup loaded.");
    } catch {
      flash("That file could not be read.");
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Your data"
        title="Snapshots & Backup"
        description="Save a restore point before big changes, or download a backup file. Restore points sync to your account when signed in."
        action={
          <div className="flex gap-2">
            <label>
              <input
                type="file"
                accept="application/json"
                aria-label="Import backup file"
                className="peer sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadFile(file);
                  e.target.value = "";
                }}
              />
              <span className="press inline-flex min-h-11 cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 items-center justify-center gap-2 rounded-full border border-border bg-surface px-5 text-sm font-semibold shadow-sheet transition-paper hover:-translate-y-0.5 hover:shadow-lift">
                <Upload className="size-4" /> Import backup
              </span>
            </label>
            <Button onClick={take}>
              <Camera className="mr-2 size-4" /> Take snapshot
            </Button>
          </div>
        }
      />

      <section className="bento-grid mb-6 sm:grid-cols-3">
        <div className="bento-cell">
          <p className="kpi-value">{state.decks.length}</p>
          <p className="kpi-label mt-2">Decks right now</p>
        </div>
        <div className="bento-cell">
          <p className="kpi-value">{cardCount}</p>
          <p className="kpi-label mt-2">Cards right now</p>
        </div>
        <div className="bento-cell">
          <p className="kpi-value">{snapshots.length}</p>
          <p className="kpi-label mt-2">Saved snapshots</p>
        </div>
      </section>

      {notice && (
        <div className="mb-6 rounded-2xl border border-primary/30 bg-primary/10 px-5 py-4 text-sm">
          {notice}
        </div>
      )}

      {loadFailed && (
        <div className="mb-6 rounded-2xl border border-destructive/30 bg-destructive/10 px-5 py-4 text-sm">
          <p className="font-medium">Your saved library couldn&apos;t be loaded.</p>
          <p className="mt-1 text-muted-foreground">
            Knowly started empty and a copy of the unreadable data was preserved, so nothing has
            been overwritten. Restore a backup below to recover it, or start fresh.
          </p>
          <Button size="sm" variant="outline" className="mt-3" onClick={acknowledgeLoadFailure}>
            Start fresh — my old data wasn&apos;t loaded
          </Button>
        </div>
      )}

      {corrupt && (
        <div className="mb-6 rounded-3xl border border-warning/40 bg-warning/10 p-6">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle className="size-4 shrink-0" />A preserved copy of your library was found
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Knowly couldn&apos;t read your saved library, so it kept the unreadable copy instead of
            overwriting it.
            {corrupt.savedAt ? ` Preserved ${fmt(corrupt.savedAt)} · ` : " "}
            {fmtSize(corrupt.size)}
            {corrupt.deckCount !== null
              ? ` · ${corrupt.deckCount} deck${corrupt.deckCount === 1 ? "" : "s"}`
              : " · deck count unknown"}
            . Try recovering it — anything too damaged to repair is skipped and counted.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void recoverCorrupt()} disabled={recoverBusy}>
              <RotateCcw className="mr-1.5 size-3.5" /> Try to recover this copy
            </Button>
            <Button size="sm" variant="outline" onClick={() => void discardCorrupt()}>
              <Trash2 className="mr-1.5 size-3.5" /> Discard
            </Button>
          </div>
        </div>
      )}

      <div className="grid gap-3">
        {!loaded ? null : snapshots.length === 0 ? (
          <div className="empty-state">
            <Camera className="mx-auto mb-3 size-8 text-muted-foreground" />
            <p className="font-medium">No snapshots yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Take one before importing, merging or deleting anything — restoring takes one click.
            </p>
          </div>
        ) : (
          snapshots.map((snap) => (
            <div
              key={snap.id}
              className="flex flex-wrap items-center justify-between gap-3 panel p-6"
            >
              <div>
                <p className="font-medium">{fmt(snap.createdAt)}</p>
                <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="secondary" className="text-[11px]">
                    {snap.deckCount} decks
                  </Badge>
                  <Badge variant="secondary" className="text-[11px]">
                    {snap.cardCount} cards
                  </Badge>
                </div>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => download(snap)}>
                  <Download className="mr-1.5 size-3.5" /> Download
                </Button>
                <Button size="sm" onClick={() => restore(snap)}>
                  <RotateCcw className="mr-1.5 size-3.5" /> Restore
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => remove(snap.id)}
                  aria-label="Delete snapshot"
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

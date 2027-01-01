import { describe, expect, it, vi } from "vitest";
import {
  BACKUP_BUNDLE_VERSION,
  applyBackupBundle,
  buildBackupBundle,
  describeBackupPreview,
  parseBackupBundle,
  type BackupBundleParts,
} from "./backup-v2";
import { DEFAULT_STATE } from "./defaults";

function parts(): BackupBundleParts {
  const state = {
    ...DEFAULT_STATE,
    decks: [{ ...DEFAULT_STATE.decks[0], id: "deck-1", title: "Biology", questions: [{}, {}, {}] }],
    courses: [],
    modules: [],
    history: [{}, {}],
  } as unknown as BackupBundleParts["state"];
  return {
    state,
    notes: {
      notebooks: [{ id: "nb-1" }, { id: "nb-2" }] as never,
      pages: [{ id: "pg-1" }] as never,
    },
    localContent: { restorePoints: [{ id: "rp-1" }] as never, modulePrintPages: { m1: ["a"] } },
    avatar: "data:image/png;base64,AAA",
    wallpaper: null,
    appVersion: "5.2.4",
  };
}

describe("buildBackupBundle", () => {
  it("writes a versioned bundle whose manifest counts everything", () => {
    const bundle = buildBackupBundle(parts());
    expect(bundle.kind).toBe("knowly-backup");
    expect(bundle.version).toBe(BACKUP_BUNDLE_VERSION);
    expect(bundle.manifest.appVersion).toBe("5.2.4");
    expect(bundle.manifest.counts.decks).toBe(1);
    expect(bundle.manifest.counts.cards).toBe(3);
    expect(bundle.manifest.counts.sessions).toBe(2);
    expect(bundle.manifest.counts.notebookPages).toBe(1);
    expect(bundle.manifest.counts.restorePoints).toBe(1);
    expect(bundle.manifest.counts.sessions).toBe(2);
    expect(bundle.manifest.byteSize).toBeGreaterThan(0);
    expect(bundle.avatar).toBe("data:image/png;base64,AAA");
  });
});

describe("Potato Mode never rides in a backup", () => {
  it("build strips potatoMode from state and restore points, and inline media", () => {
    const bundleParts = parts();
    bundleParts.state = {
      ...bundleParts.state,
      settings: {
        ...bundleParts.state.settings,
        potatoMode: true,
        avatarImage: "data:image/png;base64,INLINE",
        wallpaper: "data:image/png;base64,WALL",
      },
    } as never;
    bundleParts.localContent = {
      restorePoints: [
        {
          id: "rp-1",
          label: "x",
          createdAt: 1,
          deckCount: 0,
          cardCount: 0,
          data: {
            ...DEFAULT_STATE,
            settings: { ...DEFAULT_STATE.settings, potatoMode: true },
          },
        },
      ] as never,
      modulePrintPages: {},
    };
    const bundle = buildBackupBundle(bundleParts);
    expect(JSON.stringify(bundle)).not.toContain("potatoMode");
    expect(bundle.state.settings.avatarImage).toBeNull();
    expect(bundle.state.settings.wallpaper).toBeNull();
    expect(bundle.avatar).toBe("data:image/png;base64,AAA");
  });

  it("parse and apply strip a crafted/old bundle's potatoMode", async () => {
    const bundle = buildBackupBundle(parts());
    const crafted = {
      ...bundle,
      state: {
        ...bundle.state,
        settings: { ...bundle.state.settings, potatoMode: true },
      },
    };
    const parsed = parseBackupBundle(JSON.stringify(crafted));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(JSON.stringify(parsed.bundle.state)).not.toContain("potatoMode");

    const importState = vi.fn((_json: string) => true);
    await applyBackupBundle(crafted as never, {
      importState,
      replaceNotes: async () => {},
      replaceLocalContent: async () => {},
      saveAvatar: async () => {},
      saveWallpaper: async () => {},
    });
    expect(importState.mock.calls[0][0]).not.toContain("potatoMode");
  });
});

describe("parseBackupBundle", () => {
  it("round-trips a bundle built by this app", () => {
    const bundle = buildBackupBundle(parts());
    const parsed = parseBackupBundle(JSON.stringify(bundle));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.preview.counts.decks).toBe(1);
    expect(parsed.preview.counts.notebooks).toBe(2);
    expect(parsed.preview.tooNew).toBe(false);
    expect(describeBackupPreview(parsed.preview)).toContain("1 deck");
    expect(describeBackupPreview(parsed.preview)).toContain("2 notebooks");
  });

  it("refuses a bundle newer than the app", () => {
    const bundle = buildBackupBundle(parts());
    const parsed = parseBackupBundle(
      JSON.stringify({ ...bundle, version: BACKUP_BUNDLE_VERSION + 1 }),
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error).toMatch(/newer Knowly/);
  });

  it("reports a v1 raw-state file as legacy instead of misreading it", () => {
    const parsed = parseBackupBundle(JSON.stringify({ decks: [], settings: {} }));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error).toMatch(/older \(v1\) backup/);
  });

  it("rejects garbage and damaged bundles", () => {
    expect(parseBackupBundle("not json").ok).toBe(false);
    expect(parseBackupBundle(JSON.stringify({ kind: "knowly-backup" })).ok).toBe(false);
    const bundle = buildBackupBundle(parts());
    const damaged = { ...bundle, notes: { notebooks: "nope", pages: [] } };
    expect(parseBackupBundle(JSON.stringify(damaged)).ok).toBe(false);
  });
});

describe("applyBackupBundle", () => {
  it("writes every part through the caller's import functions", async () => {
    const bundle = buildBackupBundle(parts());
    const importState = vi.fn(() => true);
    const replaceLocalContent = vi.fn(async () => {});
    const replaceNotes = vi.fn(async () => {});
    const saveAvatar = vi.fn(async () => {});
    const saveWallpaper = vi.fn(async () => {});
    const ok = await applyBackupBundle(bundle, {
      importState,
      replaceLocalContent,
      replaceNotes,
      saveAvatar,
      saveWallpaper,
    });
    expect(ok).toBe(true);
    expect(importState).toHaveBeenCalledOnce();
    expect(replaceNotes).toHaveBeenCalledWith(bundle.notes);
    expect(replaceLocalContent).toHaveBeenCalledWith(bundle.localContent);
    expect(saveAvatar).toHaveBeenCalledWith("data:image/png;base64,AAA");
    expect(saveWallpaper).toHaveBeenCalledWith(null);
  });

  it("restores bundle images into live settings, without potatoMode", async () => {
    const bundleParts = parts();
    bundleParts.wallpaper = "data:image/png;base64,WALL";
    bundleParts.state = {
      ...bundleParts.state,
      settings: { ...bundleParts.state.settings, potatoMode: true },
    } as never;
    const bundle = buildBackupBundle(bundleParts);
    let imported = "";
    const ok = await applyBackupBundle(bundle, {
      importState: (json) => {
        imported = json;
        return true;
      },
      replaceLocalContent: async () => {},
      replaceNotes: async () => {},
      saveAvatar: async () => {},
      saveWallpaper: async () => {},
    });
    expect(ok).toBe(true);
    const settings = (JSON.parse(imported) as { settings: Record<string, unknown> }).settings;
    expect(settings.avatarImage).toBe("data:image/png;base64,AAA");
    expect(settings.wallpaper).toBe("data:image/png;base64,WALL");
    expect(settings).not.toHaveProperty("potatoMode");
  });

  it("writes nothing when the state itself will not import", async () => {
    const bundle = buildBackupBundle(parts());
    const replaceNotes = vi.fn(async () => {});
    const ok = await applyBackupBundle(bundle, {
      importState: () => false,
      replaceLocalContent: async () => {},
      replaceNotes,
      saveAvatar: async () => {},
      saveWallpaper: async () => {},
    });
    expect(ok).toBe(false);
    expect(replaceNotes).not.toHaveBeenCalled();
  });
});

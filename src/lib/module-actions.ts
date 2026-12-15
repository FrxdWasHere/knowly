import { toast } from "sonner";
import { serializeModuleJson, validateModuleJson } from "@/lib/module-schema";
import { downloadOrShare, type DownloadResult } from "@/lib/download-or-share";
import type { Module, ModuleProgress } from "@/lib/types";
import type { RecordSessionInput } from "@/store/knowly";

export async function downloadModuleJson(module: Module): Promise<DownloadResult> {
  const json = serializeModuleJson(module);
  // The editor can hold unfinished structured blocks; never present a
  // download Knowly itself would refuse to re-import as a portable copy.
  const check = validateModuleJson(json);
  if (!check.ok) {
    toast.error("This module isn't ready to export yet", {
      description: `Finish these fields first: ${check.errors.slice(0, 3).join("; ")}`,
    });
    return "cancelled";
  }
  const blob = new Blob([json], { type: "application/json" });
  const result = await downloadOrShare(
    blob,
    `${module.title.replace(/[/:*?"<>|]+/g, "-").trim() || "module"} — knowly module.json`,
  );
  if (result === "cancelled") return result;
  toast.success(
    result === "shared"
      ? "Module file shared"
      : result === "downloaded"
        ? "Module file downloaded"
        : "Module file download requested — check your files",
  );
  return result;
}

export function markModuleComplete(
  module: Module,
  deps: {
    updateModuleProgress: (
      moduleId: string,
      updater: (p: ModuleProgress) => ModuleProgress,
    ) => void;
    recordSession: (input: RecordSessionInput) => void;
  },
): void {
  deps.updateModuleProgress(module.id, (p) => ({
    ...p,
    status: "completed",
    completedAt: Date.now(),
  }));
  deps.recordSession({
    mode: "study",
    deckIds: module.linkedDeckIds,
    deckTitles: [module.title],
    // XP-only award: completing a module answers nothing, so record no
    // answered session at all — no fabricated perfect score, no fake
    // study time, no history entry, no streak day (report item #15).
    answered: 0,
    correct: 0,
    skipped: 0,
    durationMs: 0,
    xpEarned: 25,
    bestCombo: 0,
    masteredIds: {},
    conceptStats: {},
    xpOnly: true,
  });
  toast.success("Module complete — +25 XP");
}

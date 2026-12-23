/**
 * Sync conflict dialog (report item 142).
 *
 * Shown when another device saved to the cloud copy first: both sides
 * are shown (device, updated time, deck / course / session counts,
 * size) with three choices — Keep mine, Take theirs, Keep both. The
 * dialog cannot be dismissed without choosing: there is no safe
 * default, and closing it would leave the push hanging. A recovery
 * backup of this device's copy was already saved before the dialog
 * opened, so no choice destroys anything.
 */
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatBytes } from "@/lib/storage-usage";
import type { SyncConflict, SyncConflictChoice, SyncConflictSide } from "@/lib/sync-conflict";

function formatUpdatedAt(updatedAt: string | null): string {
  if (!updatedAt) return "unknown time";
  const date = new Date(updatedAt);
  return Number.isNaN(date.getTime()) ? updatedAt : date.toLocaleString();
}

function SideCard({ side }: { side: SyncConflictSide }) {
  return (
    <div className="panel-quiet p-5">
      <p className="font-display text-base font-semibold">{side.label}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        Updated {formatUpdatedAt(side.updatedAt)}
      </p>
      <dl className="mt-3 space-y-1 text-[13px]">
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Decks</dt>
          <dd className="font-medium tabular-nums">{side.deckCount}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Courses</dt>
          <dd className="font-medium tabular-nums">{side.courseCount}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Exams</dt>
          <dd className="font-medium tabular-nums">{side.examCount}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Study sessions</dt>
          <dd className="font-medium tabular-nums">{side.sessionCount}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Size</dt>
          <dd className="font-medium tabular-nums">{formatBytes(side.sizeBytes)}</dd>
        </div>
      </dl>
    </div>
  );
}

export function SyncConflictDialog({
  conflict,
  onResolve,
}: {
  conflict: SyncConflict | null;
  onResolve: (choice: SyncConflictChoice) => void;
}) {
  return (
    <Dialog open={conflict !== null}>
      <DialogContent
        className="max-w-lg anim-pop [&>button]:hidden"
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="size-5 text-primary" aria-hidden />
            Another device changed your cloud copy
          </DialogTitle>
          <DialogDescription>
            This device and another device both edited your library. A recovery backup of this
            device&apos;s copy was saved first. Keep both preserves both sides&apos; decks and
            exams; the other choices replace one side with the other.
          </DialogDescription>
        </DialogHeader>
        {conflict && (
          <div className="grid gap-4 sm:grid-cols-2">
            <SideCard side={conflict.mine} />
            <SideCard side={conflict.theirs} />
          </div>
        )}
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => onResolve("theirs")}>
            Take theirs
          </Button>
          <Button variant="outline" autoFocus onClick={() => onResolve("both")}>
            Keep both
          </Button>
          <Button onClick={() => onResolve("mine")}>Keep mine</Button>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          Keep both uploads this device&apos;s library with the other device&apos;s decks added as
          &ldquo;(from other device)&rdquo; copies, plus any exams and exam attempts only the other
          device has. The other device&apos;s courses, history and settings are not merged.
        </p>
      </DialogContent>
    </Dialog>
  );
}

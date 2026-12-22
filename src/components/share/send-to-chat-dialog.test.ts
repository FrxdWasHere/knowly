/**
 * Send-to-chat picker tests: the pure list/selection logic the dialog
 * renders from — splitting threads into DMs/groups and filtering by
 * name. The dialog component itself needs auth + router providers, so
 * it is exercised through these helpers, not mounted here.
 */
import { describe, expect, it } from "vitest";
import { filterThreadSummaries, splitThreadsByKind } from "./send-to-chat-dialog";
import type { ChatThreadSummary } from "@/lib/social/types";

function summary(
  overrides: Partial<ChatThreadSummary> & { id: string; kind: "dm" | "group" },
): ChatThreadSummary {
  return {
    thread: {
      id: overrides.id,
      kind: overrides.kind,
      title: overrides.kind === "group" ? overrides.id : null,
      created_by: "user-a",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    },
    member_ids: ["user-a", "user-b"],
    latest_message: null,
    last_message_at: null,
    ...overrides,
  };
}

const profiles = new Map([
  ["user-b", { display_name: "Jade" }],
  ["user-c", { display_name: "Cid" }],
]);

const threads: ChatThreadSummary[] = [
  summary({ id: "dm-1", kind: "dm", member_ids: ["user-a", "user-b"] }),
  summary({ id: "dm-2", kind: "dm", member_ids: ["user-a", "user-c"] }),
  summary({ id: "group-1", kind: "group", member_ids: ["user-a", "user-b", "user-c"] }),
];

describe("splitThreadsByKind", () => {
  it("splits DMs from groups, keeping list order", () => {
    const { dms, groups } = splitThreadsByKind(threads);
    expect(dms.map((s) => s.thread.id)).toEqual(["dm-1", "dm-2"]);
    expect(groups.map((s) => s.thread.id)).toEqual(["group-1"]);
  });

  it("returns empty sections when there is nothing to show", () => {
    expect(splitThreadsByKind([])).toEqual({ dms: [], groups: [] });
  });
});

describe("filterThreadSummaries", () => {
  it("returns everything on an empty query", () => {
    expect(filterThreadSummaries(threads, "", "user-a", profiles)).toEqual(threads);
    expect(filterThreadSummaries(threads, "   ", "user-a", profiles)).toEqual(threads);
  });

  it("matches a DM by the other person's display name, case-insensitively", () => {
    expect(
      filterThreadSummaries(threads, "jade", "user-a", profiles).map((s) => s.thread.id),
    ).toEqual(["dm-1"]);
    expect(
      filterThreadSummaries(threads, "JADE", "user-a", profiles).map((s) => s.thread.id),
    ).toEqual(["dm-1"]);
  });

  it("matches a group by its title", () => {
    const grouped = summary({
      id: "Bio Cram Crew",
      kind: "group",
      member_ids: ["user-a", "user-b"],
    });
    const found = filterThreadSummaries([grouped], "cram", "user-a", profiles);
    expect(found).toHaveLength(1);
  });

  it("matches a partial name and returns nothing when nothing matches", () => {
    expect(
      filterThreadSummaries(threads, "ja", "user-a", profiles).map((s) => s.thread.id),
    ).toEqual(["dm-1"]);
    expect(filterThreadSummaries(threads, "zzz", "user-a", profiles)).toEqual([]);
  });
});

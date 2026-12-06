/**
 * Notebook audio recording limits (item 42): recordings auto-stop at a
 * time or size cap, show a live elapsed timer, and deliver chunks
 * incrementally via `MediaRecorder.start(1000)`.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MAX_RECORDING_BYTES,
  MAX_RECORDING_MS,
  RECORDING_TIMESLICE_MS,
  formatRecordingElapsed,
  recordingSizeExceeded,
} from "./audio-recording";

describe("formatRecordingElapsed", () => {
  it("formats m:ss with zero-padded seconds", () => {
    expect(formatRecordingElapsed(0)).toBe("0:00");
    expect(formatRecordingElapsed(999)).toBe("0:00");
    expect(formatRecordingElapsed(1000)).toBe("0:01");
    expect(formatRecordingElapsed(61000)).toBe("1:01");
    expect(formatRecordingElapsed(600000)).toBe("10:00");
  });

  it("never goes negative", () => {
    expect(formatRecordingElapsed(-5000)).toBe("0:00");
  });
});

describe("recording caps", () => {
  it("caps recordings at 10 minutes", () => {
    expect(MAX_RECORDING_MS).toBe(10 * 60 * 1000);
  });

  it("caps recordings at about 10 MB", () => {
    expect(MAX_RECORDING_BYTES).toBe(10 * 1024 * 1024);
    expect(recordingSizeExceeded(MAX_RECORDING_BYTES - 1)).toBe(false);
    expect(recordingSizeExceeded(MAX_RECORDING_BYTES)).toBe(true);
    expect(recordingSizeExceeded(MAX_RECORDING_BYTES + 1)).toBe(true);
  });

  it("delivers chunks every second", () => {
    expect(RECORDING_TIMESLICE_MS).toBe(1000);
  });
});

describe("notebook route wires the caps in", () => {
  const route = readFileSync(
    fileURLToPath(
      new URL("../../routes/_authenticated/notes.$notebookId.tsx", import.meta.url),
    ),
    "utf8",
  );

  it("starts the recorder with a 1-second timeslice", () => {
    expect(route).toContain("recorder.start(RECORDING_TIMESLICE_MS)");
  });

  it("auto-stops at the time cap and shows a live elapsed timer", () => {
    expect(route).toContain("MAX_RECORDING_MS");
    expect(route).toContain("formatRecordingElapsed(recordingElapsed)");
    expect(route).toContain("10 minute limit");
  });

  it("auto-stops at the size cap", () => {
    expect(route).toContain("recordingSizeExceeded(bytes)");
    expect(route).toContain("10 MB limit");
  });

  it("stops the recorder and releases the mic when leaving the page", () => {
    expect(route).toContain("current.recorder.stop()");
    expect(route).toContain("current.stream.getTracks().forEach((track) => track.stop())");
  });
});

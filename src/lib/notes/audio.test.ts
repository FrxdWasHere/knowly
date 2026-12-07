/**
 * Feature 132 — audio notes v2: 10-minute cap, live timer, waveform,
 * manual transcript.
 */
import { describe, expect, it } from "vitest";
import {
  AUDIO_MAX_DURATION_MS,
  AUDIO_TRANSCRIPT_MAX_LENGTH,
  AUDIO_WAVEFORM_BARS,
  audioDurationLabel,
  downsampleWaveform,
  formatRecordingTime,
  normalizeTranscript,
  normalizeWaveform,
  recordingCapProgress,
  recordingHitCap,
} from "./audio";

describe("formatRecordingTime", () => {
  it("formats seconds and minutes", () => {
    expect(formatRecordingTime(0)).toBe("0:00");
    expect(formatRecordingTime(7_000)).toBe("0:07");
    expect(formatRecordingTime(204_000)).toBe("3:24");
    expect(formatRecordingTime(600_000)).toBe("10:00");
  });

  it("clamps negatives to 0:00", () => {
    expect(formatRecordingTime(-5000)).toBe("0:00");
  });
});

describe("recording cap", () => {
  it("is 10 minutes", () => {
    expect(AUDIO_MAX_DURATION_MS).toBe(10 * 60 * 1000);
  });

  it("reports progress toward the cap", () => {
    expect(recordingCapProgress(0)).toBe(0);
    expect(recordingCapProgress(300_000)).toBe(0.5);
    expect(recordingCapProgress(600_000)).toBe(1);
    expect(recordingCapProgress(900_000)).toBe(1);
  });

  it("hits the cap exactly at 10 minutes", () => {
    expect(recordingHitCap(599_999)).toBe(false);
    expect(recordingHitCap(600_000)).toBe(true);
  });
});

describe("downsampleWaveform", () => {
  it("returns exactly the bar count, each the peak of its bucket", () => {
    const bars = downsampleWaveform([0.1, 0.9, 0.2, 0.4], 2);
    expect(bars).toHaveLength(2);
    expect(bars[0]).toBeCloseTo(0.9);
    expect(bars[1]).toBeCloseTo(0.4);
  });

  it("returns silence for no samples", () => {
    expect(downsampleWaveform([], 4)).toEqual([0, 0, 0, 0]);
  });

  it("clamps out-of-range levels", () => {
    expect(downsampleWaveform([2, -1], 2)).toEqual([1, 0]);
  });

  it("defaults to the stored bar count", () => {
    expect(downsampleWaveform(Array.from({ length: 600 }, () => 0.5))).toHaveLength(
      AUDIO_WAVEFORM_BARS,
    );
  });
});

describe("normalizeWaveform / normalizeTranscript", () => {
  it("drops non-arrays and clamps values", () => {
    expect(normalizeWaveform(undefined)).toBeUndefined();
    expect(normalizeWaveform([0.5, 2, -1])).toEqual([0.5, 1, 0]);
    expect(normalizeWaveform([])).toBeUndefined();
  });

  it("trims transcripts and caps their length", () => {
    expect(normalizeTranscript("  hello  ")).toBe("hello");
    expect(normalizeTranscript("   ")).toBeUndefined();
    expect(normalizeTranscript(42)).toBeUndefined();
    expect(normalizeTranscript("x".repeat(AUDIO_TRANSCRIPT_MAX_LENGTH + 10))).toHaveLength(
      AUDIO_TRANSCRIPT_MAX_LENGTH,
    );
  });
});

describe("audioDurationLabel", () => {
  it("formats a stored duration and hides missing ones", () => {
    expect(audioDurationLabel(204_000)).toBe("3:24");
    expect(audioDurationLabel(undefined)).toBeNull();
    expect(audioDurationLabel(0)).toBeNull();
  });
});

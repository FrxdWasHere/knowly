/**
 * Audio notes v2 (feature 132) — caps, timer, waveform, transcript.
 *
 * Pure helpers for voice notes in notebooks. Recording itself lives in
 * the notebook page (MediaRecorder + AnalyserNode); this module holds
 * the rules both sides share so they can be unit-tested without a
 * microphone:
 *
 * - 10-minute cap with auto-stop (a recording must never balloon or run
 *   until the tab is killed).
 * - A per-recording waveform: live analyser levels sampled while
 *   recording, downsampled to a fixed bar count for storage.
 * - A manual transcript box attached to the audio element, so a spoken
 *   note can feed the same summary/quiz prompt flow as written notes
 *   (browsers have no reliable built-in speech-to-text; a transcript the
 *   user types — or pastes from their OS dictation — is the honest
 *   version, and it is searchable the moment it is saved).
 */

/** Hard cap: a voice note stops itself at 10 minutes. */
export const AUDIO_MAX_DURATION_MS = 10 * 60 * 1000;
/** Bars stored per recording (and rendered under the audio player). */
export const AUDIO_WAVEFORM_BARS = 48;
/** How often the live analyser level is sampled while recording. */
export const AUDIO_WAVEFORM_SAMPLE_MS = 100;
/** Transcripts are study text, not essays — cap what we store. */
export const AUDIO_TRANSCRIPT_MAX_LENGTH = 10_000;

/** "0:07", "3:24", "10:00" — the live recording timer. */
export function formatRecordingTime(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** 0–1 progress toward the 10-minute cap (1 once the cap is hit). */
export function recordingCapProgress(elapsedMs: number): number {
  return Math.min(1, Math.max(0, elapsedMs / AUDIO_MAX_DURATION_MS));
}

/** True once the recording has hit the cap and must auto-stop. */
export function recordingHitCap(elapsedMs: number): boolean {
  return elapsedMs >= AUDIO_MAX_DURATION_MS;
}

/**
 * Downsample raw analyser levels (0–1, one per sample) to a fixed bar
 * count for storage: each bar is the peak of its bucket, so quiet
 * stretches stay quiet and loud moments survive the squash. Always
 * returns exactly `bars` values in 0–1.
 */
export function downsampleWaveform(peaks: number[], bars: number = AUDIO_WAVEFORM_BARS): number[] {
  if (bars <= 0) return [];
  if (peaks.length === 0) return Array.from({ length: bars }, () => 0);
  const out: number[] = [];
  const bucket = peaks.length / bars;
  for (let i = 0; i < bars; i++) {
    const start = Math.floor(i * bucket);
    const end = Math.max(start + 1, Math.floor((i + 1) * bucket));
    let peak = 0;
    for (let j = start; j < end && j < peaks.length; j++) {
      peak = Math.max(peak, clampUnit(peaks[j] ?? 0));
    }
    out.push(peak);
  }
  return out;
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Clamp + trim a stored waveform back to a safe shape on load. */
export function normalizeWaveform(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const bars = value
    .slice(0, AUDIO_WAVEFORM_BARS * 4)
    .map((entry) => (typeof entry === "number" ? clampUnit(entry) : 0));
  return bars.length > 0 ? bars : undefined;
}

/** Trim a transcript to the stored cap; non-strings become undefined. */
export function normalizeTranscript(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, AUDIO_TRANSCRIPT_MAX_LENGTH);
}

/** "3:24" for a finished recording, or null when no duration is stored. */
export function audioDurationLabel(durationMs: number | undefined): string | null {
  if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs <= 0) {
    return null;
  }
  return formatRecordingTime(durationMs);
}

/**
 * Notebook audio recording limits.
 *
 * A recording used to be unbounded: `MediaRecorder.start()` with no
 * timeslice, no timer and no cap, so a long or forgotten recording became
 * one giant base64 blob in IndexedDB — and closing the tab mid-recording
 * lost it entirely. Recordings now auto-stop at a time or size cap, show a
 * live elapsed timer, and deliver chunks incrementally (`start(1000)`).
 */

/** A recording auto-stops after 10 minutes. */
export const MAX_RECORDING_MS = 10 * 60 * 1000;

/** A recording auto-stops at roughly 10 MB of audio data. */
export const MAX_RECORDING_BYTES = 10 * 1024 * 1024;

/** Timeslice passed to `MediaRecorder.start()` — chunks arrive every second. */
export const RECORDING_TIMESLICE_MS = 1000;

/** Elapsed time as `m:ss` for the live recording indicator. */
export function formatRecordingElapsed(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** True once the accumulated chunks reach the size cap. */
export function recordingSizeExceeded(totalBytes: number): boolean {
  return totalBytes >= MAX_RECORDING_BYTES;
}

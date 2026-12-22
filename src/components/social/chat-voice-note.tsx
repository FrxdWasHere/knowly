/**
 * Voice notes (chat features, theme C — items 7 + 21).
 *
 * `VoiceNoteRecorder` records with MediaRecorder and hands the finished
 * blob + duration to the route (which calls `sendVoiceNote`). A denied
 * microphone shows a clear message and never crashes the page; the
 * note stops itself at 5 minutes. `VoiceNotePlayer` plays a voice
 * message with pause, a scrub/seek slider, elapsed/total time and a
 * 1x / 1.5x / 2x speed cycle.
 *
 * Both components touch browser APIs only inside event handlers /
 * effects, so they render with renderToStaticMarkup in tests.
 */
import { useEffect, useRef, useState } from "react";
import { Mic, Pause, Play, Send, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { IconSwap } from "@/components/ui/icon-swap";
import { formatVoiceDuration, MAX_VOICE_DURATION_MS } from "@/lib/social/chat-express";

const SPEEDS = [1, 1.5, 2] as const;

/* ------------------------------------------------------------------ */
/* Recorder                                                           */
/* ------------------------------------------------------------------ */

export function VoiceNoteRecorder({
  onDone,
  onCancel,
  disabled = false,
}: {
  /** Called with the recorded blob + its duration in ms. */
  onDone: (blob: Blob, durationMs: number) => void;
  onCancel: () => void;
  disabled?: boolean;
}) {
  const [state, setState] = useState<"idle" | "recording" | "review" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const blobRef = useRef<Blob | null>(null);
  // Mirrors previewUrl for the unmount cleanup: the effect below runs once,
  // so reading the state there would always see the initial null and leak
  // the object URL.
  const previewUrlRef = useRef<string | null>(null);

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(
    () => () => {
      stopTracks();
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const start = async () => {
    setError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("This browser can't record audio — try a newer browser.");
      setState("error");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      // Denied, no mic, or the tab has no mic permission — say so plainly.
      const name = (err as { name?: string }).name ?? "";
      setError(
        name === "NotAllowedError"
          ? "Microphone access was denied — allow the microphone in your browser to record a voice note."
          : name === "NotFoundError"
            ? "No microphone was found on this device."
            : "Couldn't start the microphone — try again.",
      );
      setState("error");
      return;
    }
    streamRef.current = stream;
    chunksRef.current = [];
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream);
    } catch {
      stopTracks();
      setError("This browser can't record audio — try a newer browser.");
      setState("error");
      return;
    }
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
      blobRef.current = blob;
      const durationMs = Date.now() - startedAtRef.current;
      setElapsedMs(durationMs);
      stopTracks();
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setPreviewUrl(url);
      setState("review");
    };
    recorderRef.current = recorder;
    startedAtRef.current = Date.now();
    recorder.start(250);
    setState("recording");
    timerRef.current = window.setInterval(() => {
      const elapsed = Date.now() - startedAtRef.current;
      setElapsedMs(elapsed);
      if (elapsed >= MAX_VOICE_DURATION_MS) stop();
    }, 250);
  };

  const stop = () => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  };

  const send = () => {
    if (blobRef.current) onDone(blobRef.current, elapsedMs);
  };

  const discard = () => {
    blobRef.current = null;
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null;
    setPreviewUrl(null);
    setElapsedMs(0);
    setState("idle");
    onCancel();
  };

  if (state === "error") {
    return (
      <div
        className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm leading-6 text-destructive"
        role="alert"
      >
        <Mic className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">{error}</span>
        <button
          type="button"
          onClick={() => setState("idle")}
          className="press min-h-11 shrink-0 rounded-full px-3.5 py-2 text-xs font-semibold transition-colors hover:bg-destructive/10"
        >
          Dismiss
        </button>
      </div>
    );
  }

  if (state === "review" && previewUrl) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-[20px] border border-border bg-surface px-4 py-3 shadow-sheet">
        <span className="text-sm font-medium tabular-nums">{formatVoiceDuration(elapsedMs)}</span>
        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
          Voice note ready to send
        </span>
        <button
          type="button"
          onClick={discard}
          aria-label="Discard voice note"
          className="hit-44 grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-destructive"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          onClick={send}
          disabled={disabled}
          aria-label="Send voice note"
          className="press hit-44 grid size-9 place-items-center rounded-full bg-primary text-primary-foreground shadow-sheet transition-paper hover:bg-primary-hover disabled:opacity-50"
        >
          <Send className="size-4" aria-hidden />
        </button>
      </div>
    );
  }

  if (state === "recording") {
    return (
      <div className="flex flex-wrap items-center gap-2.5 rounded-[20px] border border-destructive/40 bg-destructive/10 px-4 py-3">
        <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-destructive" aria-hidden />
        <span className="text-sm font-medium tabular-nums">{formatVoiceDuration(elapsedMs)}</span>
        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
          Recording… tap stop when you&rsquo;re done (max 5:00)
        </span>
        <button
          type="button"
          onClick={stop}
          aria-label="Stop recording"
          className="press hit-44 grid size-9 place-items-center rounded-full bg-destructive text-destructive-foreground shadow-sheet transition-paper hover:opacity-90"
        >
          <Pause className="size-4" aria-hidden />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void start()}
      disabled={disabled}
      aria-label="Record a voice note"
      className="press grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-paper hover:bg-surface-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
    >
      <Mic className="size-5" aria-hidden />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Player                                                             */
/* ------------------------------------------------------------------ */

/** Playback for a voice message: play/pause, scrub/seek, 1x/1.5x/2x speed. */
export function VoiceNotePlayer({
  src,
  durationMs,
}: {
  src: string;
  /** From `attachment_meta.duration_ms`; the audio's own duration is the fallback. */
  durationMs?: number;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [totalMs, setTotalMs] = useState(durationMs ?? 0);
  const [speedIndex, setSpeedIndex] = useState(0);
  const speed = SPEEDS[speedIndex];

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) audio.pause();
    else void audio.play().catch(() => setPlaying(false));
  };

  const seek = (ms: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = ms / 1000;
    setCurrentMs(ms);
  };

  const cycleSpeed = () => {
    const next = (speedIndex + 1) % SPEEDS.length;
    setSpeedIndex(next);
    const audio = audioRef.current;
    if (audio) audio.playbackRate = SPEEDS[next];
  };

  return (
    <div
      className="flex items-center gap-2.5 rounded-[20px] border border-border bg-surface px-3 py-2.5 shadow-sheet"
      role="group"
      aria-label="Voice note player"
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentMs(0);
        }}
        onTimeUpdate={(event) =>
          setCurrentMs((event.target as HTMLAudioElement).currentTime * 1000)
        }
        onLoadedMetadata={(event) => {
          const audio = event.target as HTMLAudioElement;
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            setTotalMs(Math.round(audio.duration * 1000));
          }
        }}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause voice note" : "Play voice note"}
        className="press hit-44 grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-sheet transition-paper hover:bg-primary-hover"
      >
        <IconSwap
          active={playing}
          on={<Pause className="size-4" aria-hidden />}
          off={<Play className="size-4" aria-hidden />}
        />
      </button>
      <input
        type="range"
        min={0}
        max={Math.max(totalMs, 1)}
        step={100}
        value={Math.min(currentMs, totalMs)}
        onChange={(event) => seek(Number(event.target.value))}
        aria-label="Seek in voice note"
        className="min-w-0 flex-1 accent-primary"
      />
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
        {formatVoiceDuration(currentMs)} / {formatVoiceDuration(totalMs)}
      </span>
      <button
        type="button"
        onClick={cycleSpeed}
        aria-label={`Playback speed ${speed}x — tap for ${SPEEDS[(speedIndex + 1) % SPEEDS.length]}x`}
        className={cn(
          "press min-h-9 shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold tabular-nums transition-paper",
          speed === 1 ? "text-muted-foreground hover:bg-surface-2" : "bg-primary/10 text-primary",
        )}
      >
        {speed}x
      </button>
    </div>
  );
}

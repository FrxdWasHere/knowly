import { dayKey } from "./answers";
import type { Deck, Question, QuestionType } from "./types";

/** ---------------------------------------------------------------
 *  Knowly spaced repetition — a compact SM-2 variant.
 *  Every question in a deck carries an optional scheduling card in
 *  `deck.srs`. Cards without an entry are treated as brand new and
 *  are always due.
 *  --------------------------------------------------------------- */

export const DAY_MS = 86_400_000;

export type SrsGrade = "again" | "hard" | "good" | "easy";

export interface SrsCard {
  /** ease factor, 1.3 – 3.0 */
  ease: number;
  /** current interval in days (0 = relearning today) */
  interval: number;
  /** epoch ms when the card becomes due */
  due: number;
  reps: number;
  lapses: number;
  lastReviewed: number;
  /** consecutive good/easy answers */
  streak: number;
}

/** Tunable scheduler knobs, persisted in `settings.srs`. */
export interface SrsConfig {
  /** minutes a forgotten card waits before it comes back */
  learningStepMinutes: number;
  /** multiplier applied to the interval on an "easy" grade */
  easyBonus: number;
  /** global multiplier applied to every scheduled interval (0.5–2) */
  intervalModifier: number;
  /** hard ceiling so intervals never explode */
  maxIntervalDays: number;
  /**
   * Daily Review new-card cap (feature 121): how many brand-new cards one
   * review session introduces. Overdue reviews always come first and are
   * never capped; new cards past the cap wait for tomorrow's forecast.
   */
  dailyNewCardCap: number;
}

export const DEFAULT_SRS_CONFIG: SrsConfig = {
  learningStepMinutes: 10,
  easyBonus: 1.25,
  intervalModifier: 1,
  maxIntervalDays: 365,
  dailyNewCardCap: 20,
};

/**
 * Slider ranges from Settings (learningStepMinutes 1–60, easyBonus 1–1.6,
 * intervalModifier 0.5–2, maxIntervalDays 30–730). Imported backups bypass
 * those sliders, so every merge point clamps through here (#27): a backup
 * carrying `maxIntervalDays: 0` or `intervalModifier: 0` used to silently
 * collapse every interval to 0 or 1 day. Out-of-range or non-finite values
 * fall back to the default for that knob.
 */
const clampSrsNumber = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
};

/** Hard bounds for the daily new-card cap: 0 = reviews only, 100 = uncapped in practice. */
export const DAILY_NEW_CARD_CAP_MIN = 0;
export const DAILY_NEW_CARD_CAP_MAX = 100;

export function clampDailyNewCardCap(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : NaN;
  if (Number.isNaN(n)) return DEFAULT_SRS_CONFIG.dailyNewCardCap;
  return Math.min(DAILY_NEW_CARD_CAP_MAX, Math.max(DAILY_NEW_CARD_CAP_MIN, n));
}

export function clampSrsConfig(config?: Partial<SrsConfig>): SrsConfig {
  const d = DEFAULT_SRS_CONFIG;
  return {
    learningStepMinutes: clampSrsNumber(config?.learningStepMinutes, 1, 60, d.learningStepMinutes),
    easyBonus: clampSrsNumber(config?.easyBonus, 1, 1.6, d.easyBonus),
    intervalModifier: clampSrsNumber(config?.intervalModifier, 0.5, 2, d.intervalModifier),
    maxIntervalDays: clampSrsNumber(config?.maxIntervalDays, 30, 730, d.maxIntervalDays),
    dailyNewCardCap: clampDailyNewCardCap(config?.dailyNewCardCap),
  };
}

const resolveConfig = (config?: Partial<SrsConfig>): SrsConfig => clampSrsConfig(config);

export const GRADE_META: {
  id: SrsGrade;
  label: string;
  hint: string;
  key: string;
  className: string;
}[] = [
  {
    id: "again",
    label: "Again",
    hint: "Forgot it",
    key: "1",
    className: "border-destructive/50 bg-destructive/10 text-destructive hover:bg-destructive/20",
  },
  {
    id: "hard",
    label: "Hard",
    hint: "Barely got it",
    key: "2",
    className: "border-warning/50 bg-warning/10 text-warning hover:bg-warning/20",
  },
  {
    id: "good",
    label: "Good",
    hint: "Recalled it",
    key: "3",
    className: "border-primary/50 bg-primary/10 text-primary hover:bg-primary/20",
  },
  {
    id: "easy",
    label: "Easy",
    hint: "Instant recall",
    key: "4",
    className: "border-success/50 bg-success/10 text-success hover:bg-success/20",
  },
];

const clampEase = (e: number) => Math.min(3, Math.max(1.3, Number(e.toFixed(2))));

export function newCard(now = Date.now()): SrsCard {
  return { ease: 2.5, interval: 0, due: now, reps: 0, lapses: 0, lastReviewed: 0, streak: 0 };
}

/** Interval (in days) a grade would produce, without mutating anything. */
export function previewInterval(
  card: SrsCard | undefined,
  grade: SrsGrade,
  config?: Partial<SrsConfig>,
): number {
  const cfg = resolveConfig(config);
  const c = card ?? newCard();
  const clamp = (days: number) => Math.min(cfg.maxIntervalDays, Math.max(0, days));
  switch (grade) {
    case "again":
      return 0;
    case "hard":
      return clamp(
        c.reps === 0 ? 1 : Math.max(1, Math.round(c.interval * 1.2 * cfg.intervalModifier)),
      );
    case "good":
      if (c.reps === 0) return clamp(1);
      // Relearning (interval 0 after an "again"): graduate to 1 day.
      // Jumping straight to 3 rewarded a card the learner had just
      // forgotten more than a brand-new card graded Good (Phase 11).
      if (c.interval === 0) return clamp(1);
      if (c.interval <= 1) return clamp(3);
      return clamp(Math.max(1, Math.round(c.interval * c.ease * cfg.intervalModifier)));
    case "easy":
      if (c.reps === 0) return clamp(3);
      if (c.interval === 0) return clamp(2);
      if (c.interval <= 1) return clamp(5);
      return clamp(
        Math.max(2, Math.round(c.interval * c.ease * cfg.easyBonus * cfg.intervalModifier)),
      );
  }
}

/** Apply a review grade and return the next scheduling card. */
export function schedule(
  card: SrsCard | undefined,
  grade: SrsGrade,
  now = Date.now(),
  config?: Partial<SrsConfig>,
): SrsCard {
  const cfg = resolveConfig(config);
  const c = card ?? newCard(now);
  const interval = previewInterval(c, grade, cfg);
  const easeDelta =
    grade === "again" ? -0.2 : grade === "hard" ? -0.15 : grade === "easy" ? 0.12 : 0;
  return {
    ease: clampEase(c.ease + easeDelta),
    interval,
    // relearning cards come back in the configured learning step, scheduled
    // cards in N days
    due: grade === "again" ? now + cfg.learningStepMinutes * 60_000 : now + interval * DAY_MS,
    reps: c.reps + 1,
    lapses: c.lapses + (grade === "again" ? 1 : 0),
    lastReviewed: now,
    streak: grade === "again" ? 0 : c.streak + 1,
  };
}

export type SrsStage = "new" | "learning" | "young" | "mature";

export function cardStage(card: SrsCard | undefined): SrsStage {
  if (!card || card.reps === 0) return "new";
  if (card.interval < 1) return "learning";
  if (card.interval < 21) return "young";
  return "mature";
}

export const STAGE_META: Record<SrsStage, { label: string; color: string }> = {
  new: { label: "New", color: "var(--muted-foreground)" },
  learning: { label: "Learning", color: "var(--warning)" },
  young: { label: "Getting there", color: "var(--primary)" },
  mature: { label: "Solid", color: "var(--success)" },
};

export function isDue(card: SrsCard | undefined, now = Date.now()) {
  return !card || card.due <= now;
}

export interface DeckSrs {
  total: number;
  /** due right now, including never-seen cards */
  due: number;
  /** due right now that have been seen before */
  dueReview: number;
  fresh: number;
  learning: number;
  young: number;
  mature: number;
  /** 0–100: share of the deck scheduled beyond tomorrow */
  health: number;
  /** epoch ms of the soonest upcoming (not yet due) card */
  nextDue: number | null;
  /** average ease across seen cards */
  ease: number;
  /** % of reviews that never lapsed */
  retention: number;
}

/** Questions paused by the learner, excluded from every study surface. */
export function suspendedSet(deck: Deck): Set<string> {
  return new Set(deck.suspended ?? []);
}

/**
 * The one shared pause check: true when a card is in rotation. Every study
 * surface (rounds, quiz engine, arena, cram, question bank, learning paths,
 * flashcard print) filters through this, so pausing a card removes it
 * everywhere instead of only from due counts. Leeches is the deliberate
 * exception — it lists paused cards so they can be un-paused.
 */
export function isCardActive(deck: Deck, questionId: string): boolean {
  const suspended = deck.suspended;
  return !suspended || !suspended.includes(questionId);
}

export function deckSrs(deck: Deck, now = Date.now()): DeckSrs {
  const map = deck.srs ?? {};
  const paused = suspendedSet(deck);
  let due = 0;
  let dueReview = 0;
  let fresh = 0;
  let learning = 0;
  let young = 0;
  let mature = 0;
  let easeSum = 0;
  let seen = 0;
  let lapsed = 0;
  let nextDue: number | null = null;
  let total = 0;

  for (const q of deck.questions) {
    if (paused.has(q.id)) continue;
    total += 1;
    const card = map[q.id];
    const stage = cardStage(card);
    if (stage === "new") fresh += 1;
    else if (stage === "learning") learning += 1;
    else if (stage === "young") young += 1;
    else mature += 1;

    if (card && card.reps > 0) {
      seen += 1;
      easeSum += card.ease;
      if (card.lapses > 0) lapsed += 1;
    }

    if (isDue(card, now)) {
      due += 1;
      if (card && card.reps > 0) dueReview += 1;
    } else if (card && (nextDue === null || card.due < nextDue)) {
      nextDue = card.due;
    }
  }

  const scheduled = young + mature;
  return {
    total,
    due,
    dueReview,
    fresh,
    learning,
    young,
    mature,
    health: total ? Math.round((scheduled / total) * 100) : 0,
    nextDue,
    ease: seen ? Number((easeSum / seen).toFixed(2)) : 2.5,
    retention: seen ? Math.round(((seen - lapsed) / seen) * 100) : 0,
  };
}

export interface DueItem {
  deckId: string;
  deckTitle: string;
  deckColor: string;
  question: Question;
  card: SrsCard | undefined;
}

/** Every due card across every deck, oldest-due first. */
export function collectDue(decks: Deck[], now = Date.now()): DueItem[] {
  const items: DueItem[] = [];
  for (const deck of decks) {
    const map = deck.srs ?? {};
    const paused = suspendedSet(deck);
    for (const q of deck.questions) {
      if (paused.has(q.id)) continue;
      const card = map[q.id];
      if (!isDue(card, now)) continue;
      items.push({
        deckId: deck.id,
        deckTitle: deck.title,
        deckColor: deck.color,
        question: q,
        card,
      });
    }
  }
  return items.sort((a, b) => (a.card?.due ?? 0) - (b.card?.due ?? 0));
}

export interface DailyReviewQueue {
  /** the session queue: overdue reviews first, then new cards up to the cap */
  queue: DueItem[];
  /** overdue reviews in the queue (never capped) */
  overdueReviews: number;
  /** brand-new cards admitted into the queue */
  newIncluded: number;
  /** brand-new cards held back for tomorrow because of the cap */
  deferredNew: number;
}

/**
 * Feature 121 — due-first Daily Review with a new-card cap.
 *
 * `collectDue` sorts by `due ?? 0`, which puts never-seen cards (no due
 * timestamp) ahead of overdue reviews — a learner with 500 new cards never
 * reaches the reviews that protect retention. This builder partitions
 * instead: overdue reviews first (oldest due first, uncapped), then brand-new
 * cards up to `cap` (default `DEFAULT_SRS_CONFIG.dailyNewCardCap`). The
 * remainder is reported as `deferredNew` so the UI can say what tomorrow
 * holds instead of silently dropping cards.
 */
export function buildDailyReviewQueue(
  decks: Deck[],
  now = Date.now(),
  cap: number = DEFAULT_SRS_CONFIG.dailyNewCardCap,
): DailyReviewQueue {
  const due = collectDue(decks, now);
  const reviews = due.filter((item) => item.card && item.card.reps > 0);
  const fresh = due.filter((item) => !item.card || item.card.reps === 0);
  const limit = clampDailyNewCardCap(cap);
  const admitted = fresh.slice(0, limit);
  return {
    queue: [...reviews, ...admitted],
    overdueReviews: reviews.length,
    newIncluded: admitted.length,
    deferredNew: fresh.length - admitted.length,
  };
}

/** How shaky a seen card is: higher = weaker. */
export function weakness(card: SrsCard): number {
  return card.lapses * 3 + Math.max(0, 2.5 - card.ease) * 4 - Math.min(card.streak, 5);
}

export function isWeak(card: SrsCard | undefined): card is SrsCard {
  if (!card || card.reps === 0) return false;
  return card.lapses > 0 || card.ease < 2.4 || card.streak === 0;
}

/** Every shaky card across every deck, weakest first. */
export function collectWeak(decks: Deck[], limit = 200): DueItem[] {
  const items: DueItem[] = [];
  for (const deck of decks) {
    const map = deck.srs ?? {};
    const paused = suspendedSet(deck);
    for (const q of deck.questions) {
      if (paused.has(q.id)) continue;
      const card = map[q.id];
      if (!isWeak(card)) continue;
      items.push({
        deckId: deck.id,
        deckTitle: deck.title,
        deckColor: deck.color,
        question: q,
        card,
      });
    }
  }
  return items
    .sort((a, b) => weakness(b.card as SrsCard) - weakness(a.card as SrsCard))
    .slice(0, limit);
}

/** Lapse count at which a card is considered a leech. */
export const LEECH_THRESHOLD = 3;

export interface LeechItem extends DueItem {
  card: SrsCard;
  lapses: number;
  suspended: boolean;
}

/**
 * Every card that keeps lapsing, worst first. Suspended cards are included
 * only when they also meet the lapse threshold, so they can be un-paused
 * from the same screen — a paused card with no lapses is not a leech.
 */
export function collectLeeches(decks: Deck[], threshold = LEECH_THRESHOLD): LeechItem[] {
  const items: LeechItem[] = [];
  for (const deck of decks) {
    const map = deck.srs ?? {};
    const paused = suspendedSet(deck);
    for (const q of deck.questions) {
      const card = map[q.id];
      if (!card || card.reps === 0) continue;
      const isPaused = paused.has(q.id);
      if (card.lapses < threshold) continue;
      items.push({
        deckId: deck.id,
        deckTitle: deck.title,
        deckColor: deck.color,
        question: q,
        card,
        lapses: card.lapses,
        suspended: isPaused,
      });
    }
  }
  return items.sort((a, b) => b.lapses - a.lapses || weakness(b.card) - weakness(a.card));
}

export interface ForecastDay {
  key: string;
  label: string;
  count: number;
  isToday: boolean;
}

/** Upcoming review load, starting today. */
export function forecast(
  decks: Deck[],
  days = 7,
  now = Date.now(),
  newCardCap?: number,
): ForecastDay[] {
  // Local calendar days via setDate, not now + i*DAY_MS: across a DST
  // transition the millisecond arithmetic lands on the wrong local date
  // (duplicate/skipped buckets), so the forecast silently lost a day.
  const dayAt = (offset: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + offset);
    return d;
  };
  const buckets = new Map<string, number>();
  for (let i = 0; i < days; i++) buckets.set(dayKey(dayAt(i)), 0);
  const todayKey = dayKey(now);
  const lastKey = dayKey(dayAt(days - 1));

  // Feature 121 + Phase 11: capped new cards are introduced at the cap
  // PER DAY, so the forecast spreads them across the coming days instead
  // of piling every deferred card into tomorrow (500 new cards at a
  // 20/day cap showed "480 tomorrow", a day that will never happen).
  // A cap of 0 introduces none, so new cards stay out of the forecast.
  const cap = newCardCap == null ? null : clampDailyNewCardCap(newCardCap);
  let newSeen = 0;

  for (const deck of decks) {
    const map = deck.srs ?? {};
    const paused = suspendedSet(deck);
    for (const q of deck.questions) {
      if (paused.has(q.id)) continue;
      const card = map[q.id];
      const isNew = !card || card.reps === 0;
      let key = isDue(card, now) ? todayKey : dayKey(card!.due);
      if (cap !== null && isNew && isDue(card, now)) {
        if (cap === 0) continue;
        const offset = Math.floor(newSeen / cap);
        newSeen += 1;
        if (offset >= days) continue;
        key = dayKey(dayAt(offset));
      }
      if (key > lastKey) continue;
      const bucketKey = key < todayKey ? todayKey : key;
      buckets.set(bucketKey, (buckets.get(bucketKey) ?? 0) + 1);
    }
  }

  return Array.from(buckets.entries()).map(([key, count], i) => ({
    key,
    count,
    isToday: i === 0,
    label:
      i === 0
        ? "Today"
        : i === 1
          ? "Tmrw"
          : dayAt(i).toLocaleDateString(undefined, { weekday: "short" }),
  }));
}

/** Human phrasing for a due timestamp. */
export function formatDue(due: number | null | undefined, now = Date.now()): string {
  if (due == null) return "Not scheduled";
  const diff = due - now;
  if (diff <= 0) return "Due now";
  const mins = Math.round(diff / 60_000);
  if (mins < 60) return `in ${mins}m`;
  const hours = Math.round(diff / 3_600_000);
  if (hours < 24) return `in ${hours}h`;
  const days = Math.round(diff / DAY_MS);
  if (days === 1) return "tomorrow";
  if (days < 30) return `in ${days}d`;
  const months = Math.round(days / 30);
  return `in ${months}mo`;
}

export function formatInterval(days: number, learningStepMinutes = 10): string {
  // Interval 0 means "back in the learning step" — label it with the
  // configured step, not a hardcoded 10m the learner may have changed.
  if (days <= 0) return `${learningStepMinutes}m`;
  if (days === 1) return "1d";
  if (days < 30) return `${days}d`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months}mo`;
  return `${(days / 365).toFixed(1)}y`;
}

/**
 * Map a study/quiz outcome onto a review grade.
 *
 * Speed only signals recall where the learner produced the answer from
 * memory — a flashcard recalled, or a short answer typed out. A fast
 * multiple-choice pick is as likely a lucky guess, so it grades "good",
 * never "easy" (#28). A hint (or an explanation, which reveals the answer)
 * means the answer was given away, so that is never "easy" either.
 */
export function gradeFromOutcome(
  outcome: "correct" | "incorrect" | "skip",
  timeMs?: number,
  options?: { type?: QuestionType; hintUsed?: boolean },
): SrsGrade | null {
  if (outcome === "skip") return null;
  if (outcome === "incorrect") return "again";
  const fastRecall =
    timeMs != null &&
    timeMs < 6000 &&
    !options?.hintUsed &&
    (options?.type === "flashcard" || options?.type === "short-answer");
  return fastRecall ? "easy" : "good";
}

/**
 * In-round retry cap (bug bash 2 #6): a card already graded "again" in this
 * round must not be re-graded when it comes back seconds later — a correct
 * retry would otherwise promote it to a multi-day interval and erase the
 * 10-minute relearning step. Returns null when the retry must not be
 * graded at all, so the card keeps interval 0 until the next session.
 */
export function capRetryGrade(grade: SrsGrade, gradedAgainThisRound: boolean): SrsGrade | null {
  return gradedAgainThisRound ? null : grade;
}

/**
 * Reveal-before-submit cap: an answer graded after the learner has seen
 * the answer can never earn "good"/"easy" — at best it is a shaky "hard"
 * recall (the typed input is frozen at reveal, so a correct entry was
 * typed unseen; choice types self-mark). Flashcards are exempt: reveal
 * then self-mark is their intended flow. "again" passes through.
 */
export function capRevealedGrade(
  grade: SrsGrade,
  revealedBeforeSubmit: boolean,
  type?: QuestionType,
): SrsGrade {
  if (!revealedBeforeSubmit || type === "flashcard") return grade;
  return grade === "good" || grade === "easy" ? "hard" : grade;
}

/**
 * Feature 125 — amend, don't stack: recompute a card as if `previousGrade`
 * had never been applied, then apply `newGrade` to that restored state.
 *
 * The card handed in is the one stored AFTER `previousGrade` was applied
 * (for example the "again" from a missed quiz question). Undoing it means:
 * one fewer rep, the lapse back when the previous grade was "again", the
 * ease delta reversed, and the interval back to its learning value when the
 * previous grade was "again" (a relearning card's interval is 0 by
 * construction). The streak cannot be restored exactly — "again" zeroes it
 * without recording what it was — so it stays at 0, which is the safe side:
 * the card is treated as shaky until it proves otherwise.
 *
 * This is the shared amend-not-stack helper for the quiz "retry incorrect"
 * flow (feature 125) and the "I was actually right" override (item 39):
 * a corrected answer truly corrects the record instead of adding a second
 * rep on top of the miss and leaving the lapse in place forever.
 */
export function amendSrsGrade(
  card: SrsCard,
  previousGrade: SrsGrade,
  newGrade: SrsGrade,
  now = Date.now(),
  config?: Partial<SrsConfig>,
): SrsCard {
  const easeDelta =
    previousGrade === "again"
      ? -0.2
      : previousGrade === "hard"
        ? -0.15
        : previousGrade === "easy"
          ? 0.12
          : 0;
  const restored: SrsCard = {
    ...card,
    ease: clampEase(card.ease - easeDelta),
    // "again" always sets interval 0, so the pre-miss interval is
    // unrecoverable. Restore to 1 (not 0): the miss is being erased, so
    // the re-grade must not take the just-lapsed graduation step a real
    // lapse now gets — a corrected card keeps a learning-card step.
    // Other grades keep the stored interval: the re-grade recomputes it.
    interval: previousGrade === "again" ? 1 : card.interval,
    reps: Math.max(0, card.reps - 1),
    lapses: Math.max(0, card.lapses - (previousGrade === "again" ? 1 : 0)),
    streak: previousGrade === "again" ? 0 : Math.max(0, card.streak - 1),
    lastReviewed: card.lastReviewed,
  };
  return schedule(restored, newGrade, now, config);
}

/**
 * Feature 122 — the leech drill: the shakiest cards across the library,
 * weakest first, capped to a short drill (default 5). Drawn from
 * `collectWeak`, so the drill targets the same cards the Trouble Cards page
 * lists — but drills them instead of just listing them.
 */
export function leechDrill(decks: Deck[], limit = 5): DueItem[] {
  return collectWeak(decks, limit);
}

/* ------------------------------------------------------------------ *
 * Feature 128 — exam-readiness forecast
 * ------------------------------------------------------------------ */

export interface ExamReadinessDeck {
  deckId: string;
  deckTitle: string;
  /** cards that must be seen before the exam: due now + due before it */
  workload: number;
  /** cards per day needed, spread evenly over the days left */
  cardsPerDay: number;
  /** date the deck is cleared at the planned daily pace (epoch ms, day start) */
  readyOn: number;
  /** true when the planned pace clears the deck on or before exam day */
  onTrack: boolean;
  /** concepts dragging readiness: most weak cards first */
  draggingConcepts: { concept: string; weakCards: number }[];
}

export interface ExamReadiness {
  /** whole days left until the exam (0 = today) */
  daysLeft: number;
  /** total workload across the decks */
  workload: number;
  /** cards per day needed across all decks */
  cardsPerDay: number;
  /** latest ready-on date across the decks (epoch ms, day start) */
  readyOn: number;
  /** true when every deck is on track */
  onTrack: boolean;
  perDeck: ExamReadinessDeck[];
}

/**
 * Feature 128 — "Am I ready for my exam on Friday, and what do I need to
 * do each day to be ready?" A planning view over the existing forecast
 * buckets, not a new scheduler: the workload is every active card due on or
 * before the exam (new cards count — they are due now), spread over the
 * days left at `dailyCapacity` cards a day. Concepts are ranked by how many
 * weak cards they carry, so the learner sees what is dragging readiness.
 * An exam date in the past behaves like today (everything is due now).
 */
export function examReadiness(
  decks: Deck[],
  examDate: number,
  now = Date.now(),
  dailyCapacity = 30,
): ExamReadiness {
  const dayStart = (t: number) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const examDay = dayStart(examDate);
  const today = dayStart(now);
  const daysLeft = Math.max(0, Math.round((examDay - today) / DAY_MS));
  const capacity = Math.max(1, Math.floor(dailyCapacity));
  const span = daysLeft + 1; // today counts as a study day

  const perDeck: ExamReadinessDeck[] = decks.map((deck) => {
    const map = deck.srs ?? {};
    const paused = suspendedSet(deck);
    let workload = 0;
    const weakByConcept = new Map<string, number>();
    for (const q of deck.questions) {
      if (paused.has(q.id)) continue;
      const card = map[q.id];
      // Due on or before exam day: new cards (no card / due now) count,
      // future cards past the exam do not.
      if (!card || card.due <= examDay + DAY_MS - 1) workload += 1;
      if (isWeak(card)) {
        const concept = q.concept?.trim() || "General";
        weakByConcept.set(concept, (weakByConcept.get(concept) ?? 0) + 1);
      }
    }
    const cardsPerDay = Math.ceil(workload / span);
    const daysNeeded = Math.ceil(workload / capacity);
    const readyOn = today + Math.max(0, daysNeeded - 1) * DAY_MS;
    return {
      deckId: deck.id,
      deckTitle: deck.title,
      workload,
      cardsPerDay,
      readyOn,
      onTrack: readyOn <= examDay,
      draggingConcepts: Array.from(weakByConcept.entries())
        .map(([concept, weakCards]) => ({ concept, weakCards }))
        .sort((a, b) => b.weakCards - a.weakCards)
        .slice(0, 3),
    };
  });

  const workload = perDeck.reduce((sum, d) => sum + d.workload, 0);
  // Phase 11: dailyCapacity is the learner's ONE daily budget, shared
  // across decks — not a fresh budget per deck. Two 30-card decks at
  // 30/day with the exam today used to report "on track" because each
  // deck alone fit, while the learner owed 60 cards in a day.
  const totalDaysNeeded = Math.ceil(workload / capacity);
  const readyOn = today + Math.max(0, totalDaysNeeded - 1) * DAY_MS;
  return {
    daysLeft,
    workload,
    cardsPerDay: Math.ceil(workload / span),
    readyOn,
    onTrack: readyOn <= examDay,
    perDeck: perDeck.sort((a, b) => b.workload - a.workload),
  };
}

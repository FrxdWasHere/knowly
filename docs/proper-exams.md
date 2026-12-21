# Proper Exams

Proper Exams are a first-class Knowly content type: a simulated exam paper
you sit interactively on screen and print on light paper in any doc theme.

## Where they live

- **Library → Exams** (`/exams`): list, search, tags, best score.
- **Sit** (`/exams/$examId`): paper layout with clickable answer spaces,
  optional timer, submit → marking with partial credit, answer key/review,
  rubric self-mark for long answers, retake with reshuffled answers.
- **Prompt Forge → Exam** (`/exams/forge`): strict JSON prompt preset.
  Course and module **Exam** buttons mirror the cheat-sheet button: they
  queue a prefill and open the forge with that source baked into the prompt.
- **Deck → Exam**: pick N questions, filter by question types/difficulties,
  and those become an exam.
- **Print → Exam Print** (`/print?type=proper-exam`): printable paper in
  every doc theme, answer key separate and optional. The old deck-to-paper
  builder is now **Deck Print**.

## Question types

Twenty exam-grade types joined the original nine, and all of them work
across the app (decks, course/module quizzes and checkpoints, quiz engine,
import, Prompt Forge, print) — never exam-only:

passage set, cloze passage, table interpretation, chart/graph reading,
multi-part structured, computation (unit + tolerance), error spotting,
sentence correction, assertion–reason, case/scenario set, source analysis,
diagram labelling, odd one out with justification, ranking by criteria
(partial credit), two-tier diagnostic, confidence-weighted MC, grid/matrix
selection, short constructed response (rubric self-mark), essay/long answer
(rubric self-mark), practical/performance task (checklist self-check).

Self-marked types are labelled honestly: the app never auto-passes writing
it cannot judge. Answers shuffle wherever shown, print included; matching
and diagram labels shuffle each list.

## Data

Exams and attempts live in `AppState.exams` / `AppState.examAttempts`, the
same local-first blob as decks and cheat sheets, so backup, sync and restore
carry them automatically and old saves load with empty lists. No backend, no
AI calls, no analytics. Demo/sample profile seeds one sample exam offline.

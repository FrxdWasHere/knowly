/**
 * CourseOutline emits a working href for every navigation entry: Course
 * home, every lesson (including lessons in collapsed modules, once their
 * module is the active one), every module quiz and the final exam.
 * Regression context: Fred reported the sidebar links "go nowhere". No
 * defect was found in the outline itself — the hrefs resolve and the routes
 * exist — the dead links were the module outline anchors (see
 * module-markdown.test.tsx). This test pins the course side working so a
 * future change cannot silently break it.
 */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { CourseOutline } from "@/components/app-shell";
import type { Course } from "@/lib/types";

vi.mock("@/store/knowly", () => ({
  useKnowlySelector: (selector: (state: never) => unknown) =>
    selector({
      courseProgress: {
        "course-1": {
          courseId: "course-1",
          startedAt: 1,
          lessons: {
            "lesson-1": { status: "in-progress", readFraction: 0.45, srs: {}, bookmarks: [] },
            "lesson-2": { status: "completed", srs: {}, bookmarks: [] },
          },
          questionStats: {},
          assessments: {},
        },
      },
    } as never),
  useKnowly: () => ({
    state: {
      courseProgress: {
        "course-1": {
          courseId: "course-1",
          startedAt: 1,
          lessons: {
            // Half-read: the outline must show its progress, so it no
            // longer looks identical to a lesson never started.
            "lesson-1": { status: "in-progress", readFraction: 0.45, srs: {}, bookmarks: [] },
            "lesson-2": { status: "completed", srs: {}, bookmarks: [] },
          },
          questionStats: {},
          assessments: {},
        },
      },
    },
  }),
}));

function course(): Course {
  return {
    id: "course-1",
    title: "Biology 10",
    subject: "Science",
    description: "",
    emoji: "🧬",
    color: "#22c55e",
    tags: [],
    objectives: [],
    linkedDeckIds: [],
    modules: [
      {
        id: "mod-1",
        title: "Cells",
        objectives: [],
        linkedDeckIds: [],
        lessons: [
          {
            id: "lesson-1",
            title: "The eukaryotic cell",
            summary: "",
            objectives: [],
            estimatedMinutes: 25,
            blocks: [],
            questions: [],
            linkedDeckIds: [],
          },
          {
            id: "lesson-2",
            title: "Membrane transport",
            summary: "",
            objectives: [],
            estimatedMinutes: 30,
            blocks: [],
            questions: [],
            linkedDeckIds: [],
          },
        ],
        quiz: {
          id: "quiz-1",
          title: "Cells quiz",
          questions: [
            { id: "q1", type: "short-answer", question: "Q?", answer: "A", explanation: "" },
          ],
        },
      },
      {
        id: "mod-2",
        title: "Genetics",
        objectives: [],
        linkedDeckIds: [],
        lessons: [
          {
            id: "lesson-3",
            title: "Mendel's laws",
            summary: "",
            objectives: [],
            estimatedMinutes: 20,
            blocks: [],
            questions: [],
            linkedDeckIds: [],
          },
        ],
      },
    ],
    finalExam: {
      id: "final-1",
      title: "Final exam",
      questions: [{ id: "q2", type: "short-answer", question: "Q?", answer: "A", explanation: "" }],
    },
  } as unknown as Course;
}

describe("CourseOutline hrefs", () => {
  it("emits a working href for every lesson, quiz, home and exam link", async () => {
    const c = course();
    const rootRoute = createRootRoute({ component: Outlet });
    const courseRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "courses/$courseId",
      component: () => (
        <CourseOutline course={c} pathname="/courses/course-1/lessons/lesson-3" search="" />
      ),
    });
    const lessonRoute = createRoute({
      getParentRoute: () => courseRoute,
      path: "lessons/$lessonId",
      component: () => null,
    });
    const quizRoute = createRoute({
      getParentRoute: () => courseRoute,
      path: "quiz",
      component: () => null,
    });
    const printRoute = createRoute({
      getParentRoute: () => courseRoute,
      path: "print",
      component: () => null,
    });
    const routeTree = rootRoute.addChildren([
      courseRoute.addChildren([lessonRoute, quizRoute, printRoute]),
    ]);
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/courses/course-1"] }),
    });
    await router.load();
    const html = renderToStaticMarkup(<RouterProvider router={router} />);
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs).toContain("/courses/course-1/lessons/lesson-1");
    expect(hrefs).toContain("/courses/course-1/lessons/lesson-2");
    expect(hrefs).toContain("/courses/course-1/lessons/lesson-3");
    expect(hrefs).toContain("/courses/course-1/quiz?assessment=quiz-1");
    expect(hrefs).toContain("/courses/course-1");
    expect(hrefs).toContain("/courses/course-1/quiz?assessment=final-1");
  });

  it("shows an in-progress lesson's read percent, and the completed count stays an integer", async () => {
    const c = course();
    const rootRoute = createRootRoute({ component: Outlet });
    const courseRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "courses/$courseId",
      component: () => (
        <CourseOutline course={c} pathname="/courses/course-1/lessons/lesson-3" search="" />
      ),
    });
    const routeTree = rootRoute.addChildren([courseRoute]);
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/courses/course-1"] }),
    });
    await router.load();
    const html = renderToStaticMarkup(<RouterProvider router={router} />);
    // lesson-1 is 45% read: its percent shows; lesson-2 is completed.
    expect(html).toContain("45%");
    expect(html).toContain("1/2 lessons");
  });
});

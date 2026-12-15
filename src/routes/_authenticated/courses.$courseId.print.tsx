import { createFileRoute, Link } from "@tanstack/react-router";
import { BookOpenCheck } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { CoursePrintStudio } from "@/components/print/course-print-studio";
import { Button } from "@/components/ui/button";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/courses/$courseId/print")({
  head: () => ({ meta: [{ title: "Print Course · Study Pack | Knowly" }] }),
  component: CoursePrintPage,
});

function CoursePrintPage() {
  const { courseId } = Route.useParams();
  const { state } = useKnowly();
  const course = state.courses.find((course) => course.id === courseId);

  if (!course) {
    return (
      <AppPage>
        <div className="empty-state mx-auto max-w-lg">
          <BookOpenCheck className="size-8 text-primary" />
          <h1 className="mt-4 font-display text-xl font-semibold">Course not found</h1>
          <Button asChild className="mt-5">
            <Link to="/courses">Back to courses</Link>
          </Button>
        </div>
      </AppPage>
    );
  }

  return (
    <AppPage>
      <CoursePrintStudio course={course} />
    </AppPage>
  );
}

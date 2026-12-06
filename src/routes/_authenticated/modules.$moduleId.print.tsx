import { createFileRoute, Link } from "@tanstack/react-router";
import { BookOpen } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { ModulePrintStudio } from "@/components/print/module-print-studio";
import { Button } from "@/components/ui/button";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/modules/$moduleId/print")({
  head: () => ({ meta: [{ title: "Print Module · Study Sheet | Knowly" }] }),
  component: ModulePrintPage,
});

function ModulePrintPage() {
  const { moduleId } = Route.useParams();
  const { state } = useKnowly();
  const module = state.modules.find((m) => m.id === moduleId);

  if (!module) {
    return (
      <AppPage>
        <div className="panel mx-auto max-w-lg p-8 text-center">
          <BookOpen className="mx-auto size-8 text-muted-foreground" />
          <h1 className="mt-4 font-display text-xl font-semibold">Module not found</h1>
          <Button asChild className="mt-5">
            <Link to="/modules">Back to modules</Link>
          </Button>
        </div>
      </AppPage>
    );
  }

  return (
    <AppPage>
      <ModulePrintStudio module={module} />
    </AppPage>
  );
}

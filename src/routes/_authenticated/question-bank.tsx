import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/question-bank")({
  component: QuestionBankLayout,
});

function QuestionBankLayout() {
  return <Outlet />;
}

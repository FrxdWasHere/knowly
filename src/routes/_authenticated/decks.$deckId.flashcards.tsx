import { createFileRoute, Link } from "@tanstack/react-router";
import { Layers } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { DeckFlashcardsStudio } from "@/components/print/deck-flashcards-studio";
import { Button } from "@/components/ui/button";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/decks/$deckId/flashcards")({
  head: () => ({ meta: [{ title: "Print Flashcards | Knowly" }] }),
  component: DeckFlashcardsPage,
});

function DeckFlashcardsPage() {
  const { deckId } = Route.useParams();
  const { state } = useKnowly();
  const deck = state.decks.find((deck) => deck.id === deckId);

  if (!deck) {
    return (
      <AppPage>
        <div className="panel mx-auto max-w-lg p-8 text-center">
          <Layers className="mx-auto size-8 text-muted-foreground" />
          <h1 className="mt-4 font-display text-xl font-semibold">Deck not found</h1>
          <Button asChild className="mt-5">
            <Link to="/decks">Back to decks</Link>
          </Button>
        </div>
      </AppPage>
    );
  }

  return (
    <AppPage>
      <DeckFlashcardsStudio deck={deck} />
    </AppPage>
  );
}

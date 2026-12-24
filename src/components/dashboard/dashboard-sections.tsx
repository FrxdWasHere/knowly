import { Children, isValidElement, type ReactNode } from "react";

const SECTIONS = [
  {
    title: "Today",
    description: "Your next session and daily targets",
    ids: ["continue", "due", "goal"],
  },
  {
    title: "Progress",
    description: "Your study habits and learning insights",
    ids: ["streak", "level", "stats", "achievements", "activity", "weak"],
  },
  {
    title: "Library",
    description: "Recently used study materials",
    ids: ["subjects", "decks", "courses", "notebooks", "papers"],
  },
  {
    title: "Planning",
    description: "Your schedule and review readiness",
    ids: ["schedule", "srs", "exam-readiness"],
  },
  { title: "Tools", description: "Shortcuts to your study tools", ids: ["launcher"] },
] as const;

/** Default sections provide a reading order. Custom layouts keep their flat grid. */
export function DashboardSections({
  children,
  community,
  isCustom,
  featuredId,
}: {
  children: ReactNode;
  community: ReactNode;
  isCustom: boolean;
  featuredId: "continue" | "due";
}) {
  if (isCustom)
    return (
      <>
        {children}
        {community}
      </>
    );

  const widgets = Children.toArray(children).filter(isValidElement<{ id?: string }>);
  return (
    <>
      {SECTIONS.map((section) => {
        const ids =
          section.title === "Today" && featuredId === "due"
            ? ["due", "continue", "goal"]
            : section.ids;
        const items = ids.flatMap((id) => widgets.filter((widget) => widget.props.id === id));
        if (!items.length) return null;
        return (
          <section key={section.title} className="dashboard-section">
            <header className="dashboard-section-heading">
              <h2 className="font-display text-xl font-semibold tracking-tight text-foreground">
                {section.title}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">{section.description}</p>
            </header>
            <section
              aria-label={section.title}
              className="dashboard-section-grid"
              data-section={section.title.toLowerCase()}
              data-count={items.length}
              data-featured={
                (section.title === "Today" && items.some((item) => item.props.id === featuredId)) ||
                undefined
              }
            >
              {items}
            </section>
          </section>
        );
      })}
      <section className="dashboard-section dashboard-community">
        <header className="dashboard-section-heading">
          <h2 className="font-display text-xl font-semibold tracking-tight text-foreground">
            Community
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Activity from your study community</p>
        </header>
        <section aria-label="Community" className="dashboard-section-grid">
          {community}
        </section>
      </section>
    </>
  );
}

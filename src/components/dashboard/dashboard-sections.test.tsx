import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DashboardSections } from "./dashboard-sections";

function TestWidget({ id }: { id: string }) {
  return <article data-widget={id}>{id}</article>;
}

describe("DashboardSections", () => {
  it("prioritizes due cards and groups widgets by purpose", () => {
    const html = renderToStaticMarkup(
      <DashboardSections isCustom={false} featuredId="due" community={null}>
        <TestWidget id="launcher" />
        <TestWidget id="continue" />
        <TestWidget id="activity" />
        <TestWidget id="due" />
        <TestWidget id="decks" />
      </DashboardSections>,
    );
    expect(html.indexOf('data-widget="due"')).toBeLessThan(html.indexOf('data-widget="continue"'));
    expect(html.indexOf("Today")).toBeLessThan(html.indexOf("Progress"));
    expect(html.indexOf("Progress")).toBeLessThan(html.indexOf("Library"));
    expect(html.indexOf("Library")).toBeLessThan(html.indexOf("Tools"));
    expect(html).toContain('data-featured="true"');
    expect(html).not.toContain(">Planning<");
  });

  it("preserves widget order for a custom layout", () => {
    const html = renderToStaticMarkup(
      <DashboardSections isCustom featuredId="continue" community={null}>
        <TestWidget id="launcher" />
        <TestWidget id="continue" />
      </DashboardSections>,
    );
    expect(html.indexOf('data-widget="launcher"')).toBeLessThan(
      html.indexOf('data-widget="continue"'),
    );
    expect(html).not.toContain("dashboard-section");
  });
});

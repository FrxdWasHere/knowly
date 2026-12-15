import { describe, expect, it } from "vitest";
import { buildPaletteContentGroups } from "./command-palette";

const deck = {
  id: "d1",
  title: "Cell Biology",
  subject: "Science",
  tags: ["cells"],
  questions: [{}, {}, {}],
};
const course = {
  id: "c1",
  title: "AP English",
  subject: "English",
  tags: ["rhetoric"],
  modules: [{}, {}],
};
const moduleItem = {
  id: "m1",
  title: "Fractions",
  subject: "Math",
  tags: [],
  questions: [{}],
};

describe("buildPaletteContentGroups", () => {
  it("groups decks, courses and modules with routes, subjects and count chips", () => {
    const groups = buildPaletteContentGroups([deck], [course], [moduleItem]);
    expect(groups.map((g) => g.heading)).toEqual(["Decks", "Courses", "Modules"]);
    expect(groups[0]?.items[0]).toMatchObject({
      title: "Cell Biology",
      subject: "Science",
      to: "/decks/d1",
      meta: "3 cards",
    });
    expect(groups[0]?.items[0]?.value).toBe("deck:d1");
    expect(groups[0]?.items[0]?.keywords).toContain("cells");
    expect(groups[1]?.items[0]).toMatchObject({ to: "/courses/c1", meta: "2 modules" });
    expect(groups[2]?.items[0]).toMatchObject({ to: "/modules/m1", meta: "1 question" });
  });

  it("keeps archived courses and modules out of the palette", () => {
    const groups = buildPaletteContentGroups(
      [],
      [{ ...course, archived: true }],
      [{ ...moduleItem, archived: true }],
    );
    expect(groups).toEqual([]);
  });

  it("drops empty groups instead of showing bare headings", () => {
    const groups = buildPaletteContentGroups([], [course], []);
    expect(groups.map((g) => g.heading)).toEqual(["Courses"]);
  });

  it("gives duplicate imports distinct cmdk values with shared keywords", () => {
    const groups = buildPaletteContentGroups(
      [deck, { ...deck, id: "d2" }],
      [course, { ...course, id: "c2" }],
      [moduleItem, { ...moduleItem, id: "m2" }],
    );
    for (const group of groups) {
      const values = group.items.map((item) => item.value);
      expect(new Set(values).size).toBe(values.length);
      expect(group.items[0]?.keywords).toEqual(group.items[1]?.keywords);
    }
  });

  it("singularises one-item counts", () => {
    const groups = buildPaletteContentGroups(
      [{ ...deck, questions: [{}] }],
      [{ ...course, modules: [{}] }],
      [],
    );
    expect(groups[0]?.items[0]?.meta).toBe("1 card");
    expect(groups[1]?.items[0]?.meta).toBe("1 module");
  });
});

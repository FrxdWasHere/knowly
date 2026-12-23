/**
 * Phase 3 modern primitives (Table / SegmentedControl / Tooltip /
 * Checkbox / NativeSelect / Separator / Sparkline). No jsdom in this
 * repo: static markup only, so what is asserted is semantics and
 * structure — roles, checked state, accessible names, honest empty
 * behaviour — not interaction.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./table";
import { SegmentedControl } from "./segmented-control";
import { Tooltip } from "./tooltip";
import { Checkbox } from "./checkbox";
import { NativeSelect } from "./native-select";
import { Separator } from "./separator";
import { Sparkline } from "./sparkline";
import { Field } from "./field";
import { Breadcrumb } from "./breadcrumb";
import { Input } from "./input";
import { highlightMatch } from "@/components/command-palette";

describe("Table", () => {
  it("renders scoped headers and tabular rows in a scroll well", () => {
    const html = renderToStaticMarkup(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Deck</TableHead>
            <TableHead>Average</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Biology</TableCell>
            <TableCell>82%</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    expect(html).toContain('data-slot="table-container"');
    expect(html).toContain('scope="col"');
    expect(html).toContain("tabular-nums");
    expect(html).toContain("Biology");
  });
});

describe("SegmentedControl", () => {
  it("is a radiogroup with one checked, tabbable segment", () => {
    const html = renderToStaticMarkup(
      <SegmentedControl
        ariaLabel="Source kind"
        options={[
          { value: "paste", label: "Paste" },
          { value: "deck", label: "Deck" },
        ]}
        value="deck"
        onValueChange={() => undefined}
      />,
    );
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('aria-label="Source kind"');
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html.match(/tabindex="-1"/g)).toHaveLength(1);
  });
});

describe("Tooltip", () => {
  it("echoes the control's name visually without double-announcing", () => {
    const html = renderToStaticMarkup(
      <Tooltip label="Hide Launcher">
        <button type="button" aria-label="Hide Launcher widget">
          x
        </button>
      </Tooltip>,
    );
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("Hide Launcher");
    expect(html).toContain("group-focus-within/tooltip:opacity-100");
  });
});

describe("Checkbox and NativeSelect", () => {
  it("keep native form semantics under the Paper & Ink dress", () => {
    const box = renderToStaticMarkup(<Checkbox checked readOnly aria-label="Traps" />);
    expect(box).toContain('type="checkbox"');
    expect(box).toContain("checked");
    const select = renderToStaticMarkup(
      <NativeSelect aria-label="Source deck" defaultValue="a">
        <option value="a">Biology</option>
      </NativeSelect>,
    );
    expect(select).toContain("<select");
    expect(select).toContain("appearance-none");
    expect(select).toContain("Biology");
  });
});

describe("Separator", () => {
  it("is a hairline with separator semantics", () => {
    const html = renderToStaticMarkup(<Separator />);
    expect(html).toContain('role="separator"');
    expect(html).toContain("bg-border");
  });
});

describe("Sparkline", () => {
  it("draws the real series and refuses to invent a trend", () => {
    const html = renderToStaticMarkup(
      <Sparkline values={[40, 55, 82]} label="Session accuracy, last 3 sessions" />,
    );
    expect(html).toContain('role="img"');
    expect(html).toContain("Session accuracy, last 3 sessions");
    expect(html).toContain("<polyline");
    expect(renderToStaticMarkup(<Sparkline values={[82]} label="x" />)).toBe("");
    expect(renderToStaticMarkup(<Sparkline values={[]} label="x" />)).toBe("");
  });
});

describe("Field", () => {
  it("wires label, error announcement and aria-invalid once", () => {
    const html = renderToStaticMarkup(
      <Field label="Email" error="That email looks incomplete">
        {(props) => <Input {...props} type="email" />}
      </Field>,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("aria-describedby");
    expect(html).toContain("That email looks incomplete");
  });
  it("shows the hint instead when there is no error", () => {
    const html = renderToStaticMarkup(
      <Field label="Title" hint="Shown on the deck card">
        {(props) => <Input {...props} />}
      </Field>,
    );
    expect(html).toContain("Shown on the deck card");
    expect(html).not.toContain('role="alert"');
  });
});

describe("Breadcrumb", () => {
  it("marks the current crumb and hides for a single level", () => {
    const html = renderToStaticMarkup(
      <Breadcrumb items={[{ label: "Courses" }, { label: "Biology" }, { label: "Cells" }]} />,
    );
    expect(html).toContain('aria-label="Breadcrumb"');
    expect(html).toContain('aria-current="page"');
    expect(renderToStaticMarkup(<Breadcrumb items={[{ label: "Home" }]} />)).toBe("");
  });
});

describe("highlightMatch", () => {
  it("underlines subsequence matches and leaves non-matches plain", () => {
    const hit = renderToStaticMarkup(<>{highlightMatch("Biology", "bio")}</>);
    expect(hit.match(/<mark/g)).toHaveLength(3);
    expect(renderToStaticMarkup(<>{highlightMatch("Biology", "xyz")}</>)).toBe("Biology");
    expect(renderToStaticMarkup(<>{highlightMatch("Biology", "")}</>)).toBe("Biology");
  });
});

/**
 * Tests for chat-presence-ui.tsx (props-only components, rendered with
 * renderToStaticMarkup — same pattern as chat-view.test.tsx).
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DeliveryReceipt, PresenceDot, TypingIndicator } from "./chat-presence-ui";

describe("PresenceDot", () => {
  it("renders an online dot with an Online label", () => {
    const html = renderToStaticMarkup(<PresenceDot status="online" />);
    expect(html).toContain("Online");
    expect(html).toContain("bg-emerald-500");
  });

  it("renders an offline dot with the last-seen text as its label", () => {
    const html = renderToStaticMarkup(<PresenceDot status="offline" lastSeen="last seen 2h ago" />);
    expect(html).toContain("last seen 2h ago");
    expect(html).not.toContain("bg-emerald-500");
  });

  it("renders nothing when there is no presence data", () => {
    expect(renderToStaticMarkup(<PresenceDot status="unknown" />)).toBe("");
  });
});

describe("TypingIndicator", () => {
  it("renders nothing when nobody is typing", () => {
    expect(renderToStaticMarkup(<TypingIndicator typingNames={[]} />)).toBe("");
  });

  it("renders the typing label for one and several typists", () => {
    expect(renderToStaticMarkup(<TypingIndicator typingNames={["Alex"]} />)).toContain(
      "Alex is typing…",
    );
    expect(renderToStaticMarkup(<TypingIndicator typingNames={["Alex", "Bo"]} />)).toContain(
      "Alex and Bo are typing…",
    );
  });
});

describe("DeliveryReceipt", () => {
  it("renders nothing for a null state", () => {
    expect(renderToStaticMarkup(<DeliveryReceipt state={null} />)).toBe("");
  });

  it("renders the label and names the readers in the tooltip", () => {
    const html = renderToStaticMarkup(
      <DeliveryReceipt state="read" readerNames={["Bo", "Cid"]} />,
    );
    expect(html).toContain("Read");
    expect(html).toContain("Read by Bo, Cid");
    expect(renderToStaticMarkup(<DeliveryReceipt state="sent" />)).toContain("Sent");
  });
});

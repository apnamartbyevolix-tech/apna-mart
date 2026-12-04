import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EmptyState } from "../components/MarketCards";

vi.mock("@/components/MarketChrome", () => ({ useMarket: vi.fn() }));

describe("empty-state heading hierarchy", () => {
  it("can follow a page title without skipping heading levels", () => {
    const html = renderToStaticMarkup(createElement("main", null,
      createElement("h1", null, "Local shopping"),
      createElement(EmptyState, { heading: "h2", title: "Choose your area", children: "Choose a service area." }),
    ));
    expect([...html.matchAll(/<(h[1-6])>/g)].map(match => match[1])).toEqual(["h1", "h2"]);
    expect(html).toContain("Choose your area");
  });

  it("keeps the existing subheading inside a section", () => {
    const html = renderToStaticMarkup(createElement("section", null,
      createElement("h2", null, "Available products"),
      createElement(EmptyState, { title: "No available products", children: "Check again later." }),
    ));
    expect([...html.matchAll(/<(h[1-6])>/g)].map(match => match[1])).toEqual(["h2", "h3"]);
  });
});

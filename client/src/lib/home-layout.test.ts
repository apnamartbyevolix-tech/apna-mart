import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { CustomerShell } from "../components/CustomerShell";

const fixture = vi.hoisted(() => ({ path: "/", market: {} as any }));
vi.mock("wouter", () => ({
  useLocation: () => [fixture.path, vi.fn()],
  Link: ({ children, href, ...props }: any) => createElement("a", { href, ...props }, children),
}));
vi.mock("@/lib/connectivity", () => ({ useConnectivity: () => true }));
vi.mock("@/components/MarketChrome", () => ({ useMarket: () => fixture.market, BrandMark: () => null }));
vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ t: (value: string) => value }), LanguageSelect: () => null }));
vi.mock("@/components/ReviewDemoSignIn", () => ({ ReviewDemoBanner: () => null }));
vi.mock("@/lib/trpc", () => ({ trpc: { marketplace: { search: { useQuery: () => ({}) } } } }));
vi.mock("@/components/ui/dialog", () => ({ Dialog: () => null, DialogContent: () => null, DialogDescription: () => null, DialogTitle: () => null }));

it.each([
  { path: "/", loading: true, saved: false, zoneId: undefined, visible: true, disabled: true },
  { path: "/", loading: false, saved: false, zoneId: undefined, visible: true, disabled: false },
  { path: "/", loading: true, saved: true, zoneId: undefined, visible: false, disabled: false },
  { path: "/", loading: false, saved: true, zoneId: 2, visible: false, disabled: false },
  { path: "/categories", loading: true, saved: false, zoneId: undefined, visible: false, disabled: false },
  { path: "/login", loading: false, saved: false, zoneId: undefined, visible: false, disabled: false },
])("keeps the home notice stable while respecting area restoration: $path / loading=$loading / saved=$saved", scenario => {
  fixture.path = scenario.path;
  fixture.market = { auth: {}, cart: [], areasLoading: scenario.loading, hasAreaPreference: scenario.saved, zoneId: scenario.zoneId };
  const html = renderToStaticMarkup(createElement(CustomerShell, { children: "Route content" }));
  const notice = html.match(/<button\b[^>]*class="mart-area-notice"[^>]*>/)?.[0];
  expect(!!notice).toBe(scenario.visible);
  if (notice) expect(notice.includes('disabled=""')).toBe(scenario.disabled);
});

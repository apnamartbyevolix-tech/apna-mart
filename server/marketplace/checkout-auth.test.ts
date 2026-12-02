import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appRouter } from "../routers";
import { getDb } from "../db";
import { withReviewDemo } from "../auth/review-demo-context";
import type { TrpcContext } from "../_core/context";

vi.mock("../db", () => ({ getDb: vi.fn(), upsertUser: vi.fn(), getUserByOpenId: vi.fn() }));
vi.mock("../integrations/apna-galla/config", () => ({
  assertSandbox: vi.fn(), productionConnector: () => true, sandboxEnabled: () => true,
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NODE_ENV", "production");
});
afterEach(() => vi.unstubAllEnvs());

const token = "A".repeat(43);
function caller(loginMethod: string, cookie = "") {
  return appRouter.createCaller({
    req: { headers: { cookie } }, res: {},
    user: { id: 1, openId: "checkout-auth-test", role: "user", loginMethod },
  } as unknown as TrpcContext);
}
const input = { townId: 1, zoneId: 1, shopId: 1, fulfillmentType: "pickup" as const,
  paymentMethod: "pickup" as const, items: [{ productId: 1, quantity: 1 }] };
const routes = ["quoteOrder", "placeOrder"] as const;
function request(route: typeof routes[number], api: ReturnType<typeof caller>) {
  return route === "quoteOrder" ? api.marketplace.quoteOrder(input) :
    api.marketplace.placeOrder({ ...input, idempotencyKey: "checkout-auth-test" });
}

describe("verified mobile checkout boundary", () => {
  it.each(routes)("rejects a legacy OAuth session at %s before database or stock work", async route => {
    await expect(request(route, caller("google", "webdev_app_session=legacy"))).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(getDb).not.toHaveBeenCalled();
  });
  it.each(routes)("rejects an unverified identity even with a shaped customer cookie at %s", async route => {
    await expect(request(route, caller("google", "__Host-mtm_customer=" + token))).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(getDb).not.toHaveBeenCalled();
  });
  it.each(routes)("requires the verified mobile session rather than identity metadata alone at %s", async route => {
    await expect(request(route, caller("phone-otp"))).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(getDb).not.toHaveBeenCalled();
  });
  it.each(routes)("lets an authenticated mobile identity proceed to ordinary validation at %s", async route => {
    // createContext already validates the cookie against the active session and phone identity.
    await expect(request(route, caller("phone-otp", "__Host-mtm_customer=" + token))).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(getDb).toHaveBeenCalled();
  });
  it.each(routes)("preserves the separate fictional reviewer workflow at %s", async route => {
    await expect(withReviewDemo(() => request(route, caller("review-demo")))).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(getDb).toHaveBeenCalled();
  });
});

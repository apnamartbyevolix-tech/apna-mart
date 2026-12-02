import { afterEach, describe, expect, it, vi } from "vitest";
import { orderRefreshInterval } from "./orderStatus";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("order status refresh during outages", () => {
  it("stops after a failed refresh, preserves cached data, and recovers only on manual retry", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.resetModules();
    const { QueryClient, QueryObserver } = await import("@tanstack/react-query");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let unavailable = false;
    const load = vi.fn(async () => {
      if (unavailable) throw Error("Connection unavailable");
      return { order: { status: "preparing" } };
    });
    const observer = new QueryObserver(client, { queryKey: ["order", 1], queryFn: load,
      retry: false, refetchInterval: query => orderRefreshInterval(query.state),
      refetchIntervalInBackground: true });
    const unsubscribe = observer.subscribe(() => {});
    try {
      await observer.refetch();
      expect(observer.getCurrentResult().data?.order.status).toBe("preparing");
      const initialCount = load.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(load.mock.calls.length).toBeGreaterThan(initialCount);
      unavailable = true;
      await vi.advanceTimersByTimeAsync(10_000);
      const failedCount = load.mock.calls.length;
      expect(observer.getCurrentResult().isError).toBe(true);
      expect(observer.getCurrentResult().data?.order.status).toBe("preparing");
      expect(orderRefreshInterval(client.getQueryState(["order", 1]) as any)).toBe(false);
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
      expect(load).toHaveBeenCalledTimes(failedCount);
      unavailable = false;
      await observer.refetch();
      expect(observer.getCurrentResult().isSuccess).toBe(true);
      expect(orderRefreshInterval(client.getQueryState(["order", 1]) as any)).toBe(10_000);
      const recoveredCount = load.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(load.mock.calls.length).toBeGreaterThan(recoveredCount);
    } finally { unsubscribe(); client.clear(); }
  });
  it.each(["delivered", "rejected", "cancelled", "failed_delivery"])("does not poll terminal status %s", status => {
    expect(orderRefreshInterval({ status: "success", data: { order: { status } } })).toBe(false);
  });
  it("does not schedule work before an order is loaded", () => {
    expect(orderRefreshInterval({ status: "pending" })).toBe(false);
  });
});

import { createServer } from "node:http";
import express from "express";
import { describe, expect, it } from "vitest";
import viteConfig from "../../vite.config";

describe("public shopping crawler policy", () => {
  it("serves robots.txt as plain text ahead of the SPA fallback", async () => {
    if (typeof viteConfig.publicDir !== "string") throw Error("Public assets must be configured");
    const app = express();
    app.use(express.static(viteConfig.publicDir));
    app.use((_req, res) => res.type("html").send("<html>SPA fallback</html>"));
    const server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/robots.txt`);
      const policy = await response.text();
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toMatch(/^text\/plain\b/);
      expect(policy.trim().split(/\r?\n/)).toEqual(["User-agent: *", "Allow: /", "Disallow: /api/"]);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
});

import { createServer, type RequestListener } from "node:http";
import { expect, test } from "vitest";
import { responds } from "./process";

async function withServer(listener: RequestListener, check: (port: number) => Promise<void>) {
  const server = createServer(listener);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test listener unavailable");
  try {
    await check(address.port);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
test("marimo token exchange strips token and sends cookie only to same loopback root", async () => {
  const calls: string[] = [];
  await withServer(
    (req, res) => {
      calls.push(req.url!);
      if (req.url?.includes("access_token=owned")) {
        res.writeHead(303, {
          Location: "/",
          "Set-Cookie": "session=fixture; HttpOnly; SameSite=Lax",
        });
        res.end();
        return;
      }
      expect(req.headers.cookie).toBe("session=fixture");
      res.writeHead(200);
      res.end("<html><marimo-filename hidden>notebook.py</marimo-filename></html>");
    },
    async (port) => {
      expect(await responds(port, "owned")).toBe(true);
    },
  );
  expect(calls).toEqual(["/?access_token=owned", "/"]);
});
test.each(["http://example.com/", "//example.com/", "/auth/login", "/?different=1"])(
  "never follows or forwards auth to redirect %s",
  async (location) => {
    let count = 0;
    await withServer(
      (_req, res) => {
        count++;
        res.writeHead(303, { Location: location, "Set-Cookie": "session=fixture" });
        res.end();
      },
      async (port) => {
        expect(await responds(port, "owned")).toBe(false);
      },
    );
    expect(count).toBe(1);
  },
);
test("login pages, missing auth cookie and oversized responses are not notebook readiness", async () => {
  for (const mode of ["login", "missing-cookie", "oversized"]) {
    await withServer(
      (_req, res) => {
        if (mode === "missing-cookie") {
          res.writeHead(303, { Location: "/" });
          res.end();
          return;
        }
        res.writeHead(200);
        res.end(mode === "login" ? "<html>marimo Login</html>" : `marimo${"x".repeat(300 * 1024)}`);
      },
      async (port) => {
        expect(await responds(port, "owned")).toBe(false);
      },
    );
  }
});
test("a trickling response cannot extend the absolute readiness request deadline", async () => {
  const started = Date.now();
  await withServer(
    (_req, res) => {
      res.writeHead(200);
      const ticker = setInterval(() => res.write("x"), 40);
      res.once("close", () => clearInterval(ticker));
    },
    async (port) => {
      expect(await responds(port, "owned")).toBe(false);
    },
  );
  expect(Date.now() - started).toBeLessThan(1500);
});

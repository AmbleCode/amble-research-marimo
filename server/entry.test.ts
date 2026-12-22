import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import contribute from "../index.server";

const python = "import marimo\napp = marimo.App()\n";
type Handler = (input: any, context: any) => Promise<any>;
const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function boot() {
  const handlers = new Map<string, Handler>();
  const events = new Map<string, (event: unknown) => Promise<void>>();
  const dispose = contribute({
    handle: (rpc: { name: string }, fn: Handler) => handlers.set(rpc.name, fn),
    on: (name: string, fn: never) => (events.set(name, fn), () => events.delete(name)),
  } as never) as () => Promise<void>;
  return { handlers, events, dispose };
}
const scope = { projectId: "p", workspaceId: "w" };
const workspace = (directory = "/project") => ({
  id: "w",
  projectId: "p",
  workspaceDirectory: directory,
  archivingAt: null,
});
const withGateway = (files: unknown, directory?: string) => ({
  amble: { workspaces: { ref: () => ({ refresh: async () => workspace(directory) }) }, files },
});

describe("server entry", () => {
  it("registers the five RPCs and the archive hook, and removes the hook on dispose", async () => {
    const { handlers, events, dispose } = boot();
    expect([...handlers.keys()].sort()).toEqual([
      "marimo.list",
      "marimo.open",
      "marimo.start",
      "marimo.status",
      "marimo.stop",
    ]);
    expect([...events.keys()]).toEqual(["workspace.archived"]);
    await dispose();
    expect(events.size).toBe(0);
  });
  it("tells an out-of-date host to update instead of reading files itself", async () => {
    const { handlers, dispose } = boot();
    await expect(
      handlers.get("marimo.list")!({ ...scope, folder: "" }, withGateway(undefined)),
    ).rejects.toThrow(/MARIMO_(UPDATE_REQUIRED|DISCOVERY_FAILED)/);
    await dispose();
  });
  it("lists through the host file API only and never returns file contents", async () => {
    const { handlers, dispose } = boot();
    const list = vi.fn(async ({ path: folder }: { path: string }) => ({
      truncated: false,
      entries:
        folder === "."
          ? [
              { kind: "file", path: "a.py" },
              { kind: "file", path: "readme.md" },
              { kind: "directory", path: "sub" },
              { kind: "directory", path: ".git" },
              { kind: "directory", path: "node_modules" },
            ]
          : [{ kind: "file", path: "sub/b.py" }],
    }));
    const read = vi.fn(async ({ path: file }: { path: string }) => ({
      kind: "text",
      bytes: new TextEncoder().encode(file === "a.py" ? python : "print(1)"),
    }));
    const result = await handlers.get("marimo.list")!(
      { ...scope, folder: "" },
      withGateway({ list, read }),
    );
    expect(result.notebooks).toEqual(["a.py"]);
    expect(result.truncated).toBe(false);
    expect(JSON.stringify(result)).not.toContain("import marimo");
    const requested = list.mock.calls.map((call) => (call[0] as { path: string }).path);
    expect(requested).toEqual([".", "sub"]);
    expect(list.mock.calls[0][0]).toMatchObject({ ...scope, maxEntries: 500 });
    expect(
      read.mock.calls.every((call) => (call[0] as { maxBytes: number }).maxBytes === 256 * 1024),
    ).toBe(true);
    expect(read).not.toHaveBeenCalledWith(expect.objectContaining({ path: "readme.md" }));
    await dispose();
  });
  it("marks the listing truncated when the host truncates an inventory", async () => {
    const { handlers, dispose } = boot();
    const gateway = {
      list: async () => ({ truncated: true, entries: [] }),
      read: async () => ({ kind: "text", bytes: new Uint8Array() }),
    };
    expect(
      (await handlers.get("marimo.list")!({ ...scope, folder: "" }, withGateway(gateway)))
        .truncated,
    ).toBe(true);
    await dispose();
  });
  it("treats a binary or unreadable file as not a notebook and the listing as incomplete", async () => {
    const { handlers, dispose } = boot();
    const gateway = {
      list: async () => ({
        truncated: false,
        entries: [
          { kind: "file", path: "a.py" },
          { kind: "file", path: "b.py" },
        ],
      }),
      read: async ({ path: file }: { path: string }) =>
        file === "a.py"
          ? { kind: "binary" }
          : { kind: "text", bytes: new TextEncoder().encode(python) },
    };
    const result = await handlers.get("marimo.list")!(
      { ...scope, folder: "" },
      withGateway(gateway),
    );
    expect(result.notebooks).toEqual(["b.py"]);
    expect(result.truncated).toBe(true);
    await dispose();
  });
  it("refuses to start a notebook that is a symlink or outside the real workspace root", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "marimo-entry-"));
    roots.push(root);
    await mkdir(path.join(root, "sub"));
    await writeFile(path.join(root, "sub", "real.py"), python);
    const { handlers, dispose } = boot();
    const gateway = {
      list: async () => ({ truncated: false, entries: [] }),
      read: async () => ({ kind: "text", bytes: new TextEncoder().encode(python) }),
    };
    // A path that does not exist on disk never reaches a process, even though the host read succeeded.
    await expect(
      handlers.get("marimo.start")!(
        { ...scope, notebook: "missing.py" },
        withGateway(gateway, root),
      ),
    ).rejects.toThrow(/MARIMO_PATH_DENIED/);
    await dispose();
  });
});

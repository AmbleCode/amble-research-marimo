import { expect, test, vi } from "vitest";
import type { PluginRpcContract } from "@amble/plugin";
import type { PluginHandlerContext, PluginServerContext } from "@amble/plugin/server";
type PluginRpcHandler = (input: unknown, context: PluginHandlerContext) => unknown;
import { registerNotebooks, type NotebookProcess, type NotebookFiles } from "./notebooks";
import {
  notebookPath,
  listNotebooks,
  startNotebook,
  openNotebook,
  stopNotebook,
  notebookStatus,
} from "../shared/notebooks";

const scope = { projectId: "p", workspaceId: "w" };
const python = "import marimo\napp = marimo.App()\n@app.cell\ndef _():\n    return\n";
function harness() {
  const handlers = new Map<string, (input: unknown) => Promise<unknown>>();
  const events = new Map<string, (event: unknown) => Promise<void>>();
  let current: {
    id: string;
    projectId: string;
    workspaceDirectory: string;
    archivingAt: string | null;
  } | null = {
    id: "w",
    projectId: "p",
    workspaceDirectory: "/project",
    archivingAt: null,
  };
  const context = {
    amble: { workspaces: { ref: () => ({ refresh: async () => current }) } },
  } as unknown as PluginHandlerContext;
  const files: NotebookFiles = {
    inventory: vi.fn(async () => ({
      files: ["example.py", "script.py"],
      directories: [],
      complete: true,
    })),
    read: vi.fn(async (_root, path) => (path === "script.py" ? "print('not a notebook')" : python)),
    launchTarget: vi.fn(async () => ({
      absolutePath: "/project/example.py",
      projectRoot: "/project",
    })),
  };
  const processes: Array<
    NotebookProcess & { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }
  > = [];
  const dispose = registerNotebooks(
    {
      handle(contract: PluginRpcContract, handler: PluginRpcHandler) {
        handlers.set(contract.name, async (input) =>
          contract.output.parseAsync(await handler(contract.input.parse(input), context)),
        );
      },
      on(name: string, handler: unknown) {
        events.set(name, handler as never);
        return () => events.delete(name);
      },
    } as unknown as PluginServerContext,
    {
      files: () => files,
      createProcess() {
        let state: ReturnType<NotebookProcess["status"]> = "stopped";
        const owned = {
          start: vi.fn(async () => {
            state = "running";
          }),
          status: () => state,
          open: () => "http://127.0.0.1:4321/?access_token=PRIVATE",
          stop: vi.fn(async () => {
            state = "stopped";
          }),
        };
        processes.push(owned);
        return owned;
      },
    },
  );
  const call = async <T extends { name: string; output: { parse(value: unknown): unknown } }>(
    contract: T,
    input: unknown = scope,
  ) => handlers.get(contract.name)!(input) as Promise<ReturnType<T["output"]["parse"]>>;
  return {
    call,
    files,
    dispose,
    processes,
    events,
    setWorkspace: (next: typeof current) => {
      current = next;
    },
  };
}
test("gateway discovery finds actual notebook markers without returning source; start/open/stop preserve files", async () => {
  const h = harness();
  try {
    expect(await h.call(listNotebooks, scope)).toMatchObject({
      notebooks: ["example.py"],
      truncated: false,
      session: { state: "stopped" },
    });
    const input = { ...scope, notebook: "example.py" };
    await Promise.all([h.call(startNotebook, input), h.call(startNotebook, input)]);
    expect(h.processes).toHaveLength(1);
    expect(h.processes[0].start).toHaveBeenCalledExactlyOnceWith("/project", "/project/example.py");
    expect(JSON.stringify(await h.call(notebookStatus))).not.toMatch(/PRIVATE|import marimo/);
    expect(await h.call(openNotebook)).toEqual({
      url: "http://127.0.0.1:4321/?access_token=PRIVATE",
    });
    await expect(h.call(startNotebook, { ...scope, notebook: "other.py" })).rejects.toThrow(
      "MARIMO_ALREADY_RUNNING",
    );
    await h.call(stopNotebook);
    await h.call(stopNotebook);
    expect(h.processes[0].stop).toHaveBeenCalledTimes(1);
    expect(await h.call(notebookStatus)).toMatchObject({ state: "stopped" });
    await expect(h.call(openNotebook)).rejects.toThrow("MARIMO_NOT_RUNNING");
  } finally {
    await h.dispose();
  }
});
test("live workspace/project mismatch, missing workspace and archiving deny before file or process access", async () => {
  const h = harness();
  try {
    for (const workspace of [
      null,
      { id: "w", projectId: "other", workspaceDirectory: "/secret", archivingAt: null },
      { id: "other", projectId: "p", workspaceDirectory: "/secret", archivingAt: null },
      { id: "w", projectId: "p", workspaceDirectory: "/project", archivingAt: "now" },
    ]) {
      h.setWorkspace(workspace);
      for (const contract of [listNotebooks, notebookStatus, openNotebook, stopNotebook])
        await expect(h.call(contract)).rejects.toThrow("MARIMO_SCOPE_DENIED");
      await expect(h.call(startNotebook, { ...scope, notebook: "example.py" })).rejects.toThrow(
        "MARIMO_SCOPE_DENIED",
      );
    }
    expect(h.files.inventory).not.toHaveBeenCalled();
    expect(h.files.read).not.toHaveBeenCalled();
    expect(h.processes).toHaveLength(0);
  } finally {
    await h.dispose();
  }
});
test("traversal, command-like and non-notebook selections deny without starting Python", async () => {
  const h = harness();
  try {
    for (const path of [
      "../secret.py",
      "/root.py",
      "C:/secret.py",
      "a\\b.py",
      "a/../../b.py",
      "a\n.py",
      "https://a.py",
      "a//b.py",
    ])
      expect(notebookPath.safeParse(path).success).toBe(false);
    for (const folder of ["..", "C:/", "a/../b", "/", "a\\b"])
      await expect(h.call(listNotebooks, { ...scope, folder })).rejects.toThrow(
        "MARIMO_PATH_DENIED",
      );
    await expect(h.call(startNotebook, { ...scope, notebook: "script.py" })).rejects.toThrow(
      "MARIMO_PATH_DENIED",
    );
    expect(h.processes).toHaveLength(0);
  } finally {
    await h.dispose();
  }
});
test("gateway denials and incomplete/bounded discovery remain explicit", async () => {
  const h = harness();
  try {
    vi.mocked(h.files.inventory).mockResolvedValue({
      files: Array.from({ length: 500 }, (_, i) => `n${i}.py`),
      directories: [],
      complete: false,
    });
    const result = await h.call(listNotebooks);
    expect(result).toMatchObject({ truncated: true });
    expect(h.files.read).toHaveBeenCalledTimes(100);
    vi.mocked(h.files.inventory).mockRejectedValue(new Error("secret credential"));
    await expect(h.call(listNotebooks)).rejects.toThrow("MARIMO_DISCOVERY_FAILED");
    vi.mocked(h.files.read).mockRejectedValue(new Error("secret credential"));
    await expect(h.call(startNotebook, { ...scope, notebook: "example.py" })).rejects.toThrow(
      "MARIMO_PATH_DENIED",
    );
  } finally {
    await h.dispose();
  }
});
test("workspace archive and disable clean owned servers; panel lifecycle owns no server", async () => {
  const h = harness();
  await h.call(startNotebook, { ...scope, notebook: "example.py" });
  await h.events.get("workspace.archived")!({ workspace: { id: "w", projectId: "p" } });
  expect(h.processes[0].stop).toHaveBeenCalledTimes(1);
  await h.call(startNotebook, { ...scope, notebook: "example.py" });
  await h.dispose();
  expect(h.processes[1].stop).toHaveBeenCalledTimes(1);
  await expect(h.call(notebookStatus)).rejects.toThrow("MARIMO_DISABLED");
});
test("workspace change during startup stops its server and drops the late response", async () => {
  const h = harness();
  vi.mocked(h.files.launchTarget).mockImplementation(async () => {
    h.setWorkspace({
      id: "w",
      projectId: "p",
      workspaceDirectory: "/replacement",
      archivingAt: null,
    });
    return { absolutePath: "/project/example.py", projectRoot: "/project" };
  });
  try {
    await expect(h.call(startNotebook, { ...scope, notebook: "example.py" })).rejects.toThrow(
      "MARIMO_SCOPE_DENIED",
    );
    expect(h.processes).toHaveLength(0);
  } finally {
    await h.dispose();
  }
});

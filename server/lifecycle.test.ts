import { describe, expect, it, vi } from "vitest";
import type { PluginRpcContract } from "@amble/plugin";
import type { PluginHandlerContext, PluginServerContext } from "@amble/plugin/server";
import { registerNotebooks, type NotebookFiles, type NotebookProcess } from "./notebooks";
import {
  listNotebooks,
  notebookStatus,
  openNotebook,
  startNotebook,
  stopNotebook,
} from "../shared/notebooks";

const python = "import marimo\napp = marimo.App()\n";
type Workspace = {
  id: string;
  projectId: string;
  workspaceDirectory: string;
  archivingAt: string | null;
} | null;

function harness(options: { files?: Partial<NotebookFiles>; start?: () => Promise<void> } = {}) {
  const handlers = new Map<string, (input: unknown) => Promise<any>>();
  const events = new Map<string, (event: any) => Promise<void>>();
  const workspaces = new Map<string, Workspace>();
  const workspaceFor = (id: string) =>
    workspaces.get(id) ?? {
      id,
      projectId: "p",
      workspaceDirectory: `/root/${id}`,
      archivingAt: null,
    };
  const context = {
    amble: { workspaces: { ref: (id: string) => ({ refresh: async () => workspaceFor(id) }) } },
  } as unknown as PluginHandlerContext;
  const files: NotebookFiles = {
    inventory: vi.fn(async () => ({ files: [], directories: [], complete: true })),
    read: vi.fn(async () => python),
    launchTarget: vi.fn(async (root: string, file: string) => ({
      absolutePath: `${root}/${file}`,
      projectRoot: root,
    })),
    ...options.files,
  };
  const processes: {
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    state: NotebookProcess["status"] extends () => infer S ? S : never;
  }[] = [];
  const dispose = registerNotebooks(
    {
      handle(
        contract: PluginRpcContract,
        handler: (i: unknown, c: PluginHandlerContext) => unknown,
      ) {
        handlers.set(contract.name, async (input) =>
          contract.output.parseAsync(await handler(contract.input.parse(input), context)),
        );
      },
      on: (name: string, handler: never) => (events.set(name, handler), () => events.delete(name)),
    } as unknown as PluginServerContext,
    {
      files: () => files,
      createProcess() {
        const record: any = { state: "stopped" };
        record.start = vi.fn(
          options.start ??
            (async () => {
              record.state = "running";
            }),
        );
        record.stop = vi.fn(async () => {
          record.state = "stopped";
        });
        processes.push(record);
        return {
          start: record.start,
          stop: record.stop,
          status: () => record.state,
          open: () => "http://127.0.0.1:1/?access_token=T",
        };
      },
    },
  );
  const call = (contract: { name: string }, input: unknown) => handlers.get(contract.name)!(input);
  return { call, files, processes, events, workspaces, dispose };
}
const scope = (workspaceId = "w") => ({ projectId: "p", workspaceId });
const start = (workspaceId = "w", notebook = "n.py") => ({ ...scope(workspaceId), notebook });

describe("sessions", () => {
  it("keep one server per workspace and report status per workspace", async () => {
    const h = harness();
    await h.call(startNotebook, start("a"));
    await h.call(startNotebook, start("b", "other.py"));
    expect(h.processes).toHaveLength(2);
    expect(await h.call(notebookStatus, scope("a"))).toMatchObject({
      notebook: "n.py",
      state: "running",
    });
    expect(await h.call(notebookStatus, scope("b"))).toMatchObject({
      notebook: "other.py",
      state: "running",
    });
    expect(await h.call(notebookStatus, scope("c"))).toMatchObject({
      notebook: null,
      state: "stopped",
    });
    await h.call(stopNotebook, scope("a"));
    expect(h.processes[1].stop).not.toHaveBeenCalled();
    await h.dispose();
  });
  it("cap running workspaces at 20", async () => {
    const h = harness();
    for (let i = 0; i < 20; i++) await h.call(startNotebook, start(`w${i}`));
    await expect(h.call(startNotebook, start("w20"))).rejects.toThrow(/MARIMO_LIMIT/);
    await h.call(stopNotebook, scope("w0"));
    await expect(h.call(startNotebook, start("w20"))).resolves.toMatchObject({ state: "running" });
    await h.dispose();
  });
  it("starting the same notebook again returns the running session without a second process", async () => {
    const h = harness();
    await h.call(startNotebook, start());
    await h.call(startNotebook, start());
    expect(h.processes).toHaveLength(1);
    await h.dispose();
  });
  it("restarts a failed session with a fresh process and stops the old one first", async () => {
    const h = harness();
    await h.call(startNotebook, start());
    h.processes[0].state = "failed";
    expect(await h.call(notebookStatus, scope())).toMatchObject({ state: "failed" });
    await h.call(startNotebook, start());
    expect(h.processes[0].stop).toHaveBeenCalledTimes(1);
    expect(h.processes).toHaveLength(2);
    await h.dispose();
  });
  it("a changed workspace directory stops the old server before answering anything", async () => {
    const h = harness();
    await h.call(startNotebook, start());
    h.workspaces.set("w", {
      id: "w",
      projectId: "p",
      workspaceDirectory: "/moved",
      archivingAt: null,
    });
    expect(await h.call(notebookStatus, scope())).toMatchObject({
      state: "stopped",
      notebook: null,
    });
    expect(h.processes[0].stop).toHaveBeenCalledTimes(1);
    await expect(h.call(openNotebook, scope())).rejects.toThrow(/MARIMO_NOT_RUNNING/);
    await h.dispose();
  });
  it("a missing workspace directory is denied", async () => {
    const h = harness();
    h.workspaces.set("w", { id: "w", projectId: "p", workspaceDirectory: "", archivingAt: null });
    await expect(h.call(notebookStatus, scope())).rejects.toThrow(/MARIMO_SCOPE_DENIED/);
    await h.dispose();
  });
  it("open is refused for a session that is not running", async () => {
    const h = harness();
    await h.call(startNotebook, start());
    h.processes[0].state = "failed";
    await expect(h.call(openNotebook, scope())).rejects.toThrow(/MARIMO_NOT_RUNNING/);
    await h.dispose();
  });
  it("archiving one workspace leaves the others running", async () => {
    const h = harness();
    await h.call(startNotebook, start("a"));
    await h.call(startNotebook, start("b"));
    await h.events.get("workspace.archived")!({ workspace: { id: "a", projectId: "p" } });
    expect(h.processes[0].stop).toHaveBeenCalledTimes(1);
    expect(h.processes[1].stop).not.toHaveBeenCalled();
    expect(await h.call(notebookStatus, scope("a"))).toMatchObject({ state: "stopped" });
    await h.dispose();
  });
  it("dispose stops every server and unregisters the archive hook", async () => {
    const h = harness();
    await h.call(startNotebook, start("a"));
    await h.call(startNotebook, start("b"));
    await h.dispose();
    expect(h.processes.map((p) => p.stop.mock.calls.length)).toEqual([1, 1]);
    expect(h.events.size).toBe(0);
    await expect(h.call(listNotebooks, { ...scope(), folder: "" })).rejects.toThrow(
      /MARIMO_DISABLED/,
    );
  });
});

describe("start failures", () => {
  it("maps an unexpected failure to a safe message and forgets the session", async () => {
    const h = harness({
      start: async () => {
        throw new Error("secret /home/user/.env");
      },
    });
    await expect(h.call(startNotebook, start())).rejects.toThrow(/^MARIMO_START_FAILED/);
    await expect(h.call(startNotebook, start())).rejects.not.toThrow(/secret/);
    expect(await h.call(notebookStatus, scope())).toMatchObject({ state: "stopped" });
    expect(h.processes[0].stop).toHaveBeenCalled();
    await h.dispose();
  });
  it("passes a typed MARIMO_ error through unchanged", async () => {
    const h = harness({
      start: async () => {
        throw new Error("MARIMO_TOOL_MISSING: Install Python.");
      },
    });
    await expect(h.call(startNotebook, start())).rejects.toThrow(
      "MARIMO_TOOL_MISSING: Install Python.",
    );
    await h.dispose();
  });
  it("never spawns when the host read or launch check fails", async () => {
    const h = harness({
      files: {
        launchTarget: async () => {
          throw new Error("MARIMO_PATH_DENIED: x");
        },
      },
    });
    await expect(h.call(startNotebook, start())).rejects.toThrow(/MARIMO_PATH_DENIED/);
    expect(h.processes).toHaveLength(0);
    await h.dispose();
  });
});

describe("discovery budgets", () => {
  it("skips generated and hidden directories, and stops descending past five levels", async () => {
    const tree: Record<string, { files: string[]; directories: string[] }> = {
      "": {
        files: [],
        directories: [
          "src",
          "node_modules",
          ".venv",
          "venv",
          "__pycache__",
          "dist",
          "build",
          "a/b/c/d/e/f",
        ],
      },
      src: { files: ["src/n.py"], directories: [] },
    };
    const asked: string[] = [];
    const h = harness({
      files: {
        inventory: async (_root, folder) => {
          asked.push(folder);
          return { ...(tree[folder] ?? { files: [], directories: [] }), complete: true };
        },
      },
    });
    const result = await h.call(listNotebooks, { ...scope(), folder: "" });
    expect(asked).toEqual(["", "src"]);
    expect(result.notebooks).toEqual(["src/n.py"]);
    expect(result.truncated).toBe(true); // the deep directory was not visited
    await h.dispose();
  });
  it("returns notebooks sorted and flags a 100-notebook cap as truncated", async () => {
    const names = Array.from({ length: 150 }, (_, i) => `n${String(150 - i).padStart(3, "0")}.py`);
    const h = harness({
      files: { inventory: async () => ({ files: names, directories: [], complete: true }) },
    });
    const result = await h.call(listNotebooks, { ...scope(), folder: "" });
    expect(result.notebooks).toHaveLength(100);
    expect([...result.notebooks].sort()).toEqual(result.notebooks);
    expect(result.truncated).toBe(true);
    await h.dispose();
  });
  it("ignores inventory entries that are not valid notebook paths", async () => {
    const h = harness({
      files: {
        inventory: async () => ({
          files: ["ok.py", "../x.py", "a.txt", "C:/y.py"],
          directories: [],
          complete: true,
        }),
      },
    });
    expect((await h.call(listNotebooks, { ...scope(), folder: "" })).notebooks).toEqual(["ok.py"]);
    await h.dispose();
  });
  it("only a real marimo import and App assignment count as a notebook", async () => {
    const samples: [string, boolean][] = [
      ["import marimo\napp = marimo.App()\n", true],
      ["# header\nimport marimo as mo\napp = marimo.App(width='full')", true],
      ["import marimo\napp=marimo.App()", true],
      ["import marimo", false],
      ["# import marimo\n# app = marimo.App()", false],
      ["x = 'import marimo'\napp = marimo.App()", false],
      ["import marimo_extras\napp = marimo.App()", false],
    ];
    for (const [source, expected] of samples) {
      const h = harness({
        files: {
          inventory: async () => ({ files: ["n.py"], directories: [], complete: true }),
          read: async () => source,
        },
      });
      expect(
        (await h.call(listNotebooks, { ...scope(), folder: "" })).notebooks.length === 1,
        source,
      ).toBe(expected);
      await h.dispose();
    }
  });
});

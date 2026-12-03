import type { PluginHandlerContext, PluginServerContext } from "@amble/plugin/server";
import {
  listNotebooks,
  notebookPath,
  notebookStatus,
  openNotebook,
  startNotebook,
  stopNotebook,
  type NotebookStatus,
  type Scope,
} from "../shared/notebooks";

export interface NotebookFiles {
  inventory(
    root: string,
    folder: string,
  ): Promise<{ files: string[]; directories: string[]; complete: boolean }>;
  read(root: string, file: string): Promise<string>;
  launchTarget(root: string, file: string): Promise<{ absolutePath: string; projectRoot: string }>;
}
export interface NotebookProcess {
  start(root: string, file: string): Promise<void>;
  status(): NotebookStatus["state"];
  open(): string;
  stop(): Promise<void>;
}
export interface NotebookDependencies {
  files(context: PluginHandlerContext, scope: Scope): NotebookFiles;
  createProcess(): NotebookProcess;
}
const stopped = (): NotebookStatus => ({
  notebook: null,
  state: "stopped",
  message: "No notebook server started by this plugin.",
});
const denied = () => new Error("MARIMO_SCOPE_DENIED: Select an active workspace in this project.");
const folderValid = (value: string) =>
  value === "" ||
  (!/[\\:]/.test(value) &&
    !Array.from(value).some((character) => character.charCodeAt(0) < 32) &&
    !value.startsWith("/") &&
    value.split("/").every((part) => part !== "" && part !== "." && part !== ".."));
const isNotebook = (text: string) =>
  /(?:^|\n)import marimo(?:\s|$)/.test(text) && /(?:^|\n)app\s*=\s*marimo\.App\s*\(/.test(text);
const statusMessages: Record<NotebookStatus["state"], string> = {
  running: "Notebook server is responding on the selected computer.",
  starting: "Starting the notebook server.",
  failed:
    "MARIMO_PROCESS_FAILED: The notebook server exited. Check Python and notebook dependencies, then start again.",
  stopped: "Notebook server stopped. Saved Python files are retained.",
};
async function readNotebook(files: NotebookFiles, root: string, file: string) {
  try {
    return { notebook: isNotebook(await files.read(root, file)), complete: true };
  } catch {
    return { notebook: false, complete: false };
  }
}
const skipDirectory = (directory: string) =>
  directory
    .split("/")
    .some(
      (part) =>
        part.startsWith(".") ||
        ["node_modules", "venv", "__pycache__", "dist", "build"].includes(part),
    );

function assertFolder(folder: string) {
  if (!folderValid(folder))
    throw new Error("MARIMO_PATH_DENIED: Choose a relative folder within this workspace.");
}

export function registerNotebooks(
  server: Pick<PluginServerContext, "handle" | "on">,
  deps: NotebookDependencies,
) {
  const sessions = new Map<string, { notebook: string; root: string; process: NotebookProcess }>();
  const pending = new Map<string, Promise<unknown>>();
  let disposed = false;
  const key = (scope: Scope) => JSON.stringify([scope.projectId, scope.workspaceId]);
  const exclusive = async <T>(scope: Scope, action: () => Promise<T>): Promise<T> => {
    const id = key(scope);
    const before = pending.get(id) ?? Promise.resolve();
    const operation = before
      .catch(() => {})
      .then(() => {
        if (disposed) throw new Error("MARIMO_DISABLED: The plugin has stopped.");
        return action();
      });
    pending.set(id, operation);
    try {
      return await operation;
    } finally {
      if (pending.get(id) === operation) pending.delete(id);
    }
  };
  const selected = async (scope: Scope, context: PluginHandlerContext) => {
    const workspace = await context.amble.workspaces.ref(scope.workspaceId).refresh();
    if (
      !workspace ||
      workspace.id !== scope.workspaceId ||
      workspace.projectId !== scope.projectId ||
      workspace.archivingAt ||
      !workspace.workspaceDirectory
    )
      throw denied();
    return workspace.workspaceDirectory;
  };
  const snapshot = (scope: Scope): NotebookStatus => {
    const session = sessions.get(key(scope));
    if (!session) return stopped();
    const state = session.process.status();
    return {
      notebook: session.notebook,
      state,
      message: statusMessages[state],
    };
  };
  const checked = async (scope: Scope, context: PluginHandlerContext) => {
    const root = await selected(scope, context);
    const session = sessions.get(key(scope));
    if (session && session.root !== root) {
      await session.process.stop();
      sessions.delete(key(scope));
    }
    return root;
  };
  server.handle(listNotebooks, (input, context) =>
    exclusive(input, async () => {
      const root = await checked(input, context);
      const files = deps.files(context, input);
      assertFolder(input.folder);
      const notebooks: string[] = [];
      const queue = [input.folder];
      let inspected = 0,
        complete = true;
      const deadline = Date.now() + 8000;
      try {
        // Bounded breadth-first metadata/read budgets; exclusions avoid common generated environments.
        while (queue.length && inspected < 250 && notebooks.length < 100 && Date.now() < deadline) {
          const folder = queue.shift()!;
          const inventory = await files.inventory(root, folder);
          complete &&= inventory.complete;
          for (const file of inventory.files) {
            if (!notebookPath.safeParse(file).success) continue;
            if (Date.now() >= deadline || ++inspected > 250) {
              complete = false;
              break;
            }
            const result = await readNotebook(files, root, file);
            if (result.notebook) notebooks.push(file);
            complete &&= result.complete;
            if (notebooks.length === 100) {
              complete = false;
              break;
            }
          }
          for (const directory of inventory.directories) {
            if (directory.split("/").length > 5) {
              complete = false;
              continue;
            }
            if (skipDirectory(directory)) continue;
            if (queue.length < 100) queue.push(directory);
            else complete = false;
          }
          // Directory count is part of the budget, including folders without Python files.
          inspected++;
        }
      } catch {
        throw new Error(
          "MARIMO_DISCOVERY_FAILED: This workspace folder is unavailable or outside the project boundary.",
        );
      }
      if (queue.length) complete = false;
      if ((await selected(input, context)) !== root) throw denied();
      return { notebooks: notebooks.sort(), truncated: !complete, session: snapshot(input) };
    }),
  );
  server.handle(notebookStatus, (input, context) =>
    exclusive(input, async () => {
      await checked(input, context);
      return snapshot(input);
    }),
  );
  server.handle(startNotebook, (input, context) =>
    exclusive(input, async () => {
      const root = await checked(input, context);
      const existing = sessions.get(key(input));
      if (existing && ["starting", "running"].includes(existing.process.status())) {
        if (existing.notebook !== input.notebook)
          throw new Error(
            "MARIMO_ALREADY_RUNNING: Stop the current notebook before starting another.",
          );
        return snapshot(input);
      }
      if (!existing && sessions.size >= 20)
        throw new Error(
          "MARIMO_LIMIT: Stop a notebook in another workspace before starting this one.",
        );
      if (existing) await existing.process.stop();
      let target;
      try {
        const files = deps.files(context, input);
        const content = await files.read(root, input.notebook);
        if (!isNotebook(content)) throw new Error("not a notebook");
        target = await files.launchTarget(root, input.notebook);
      } catch {
        throw new Error(
          "MARIMO_PATH_DENIED: Choose an existing marimo Python notebook within this workspace.",
        );
      }
      if ((await selected(input, context)) !== root) throw denied();
      const process = deps.createProcess();
      const session = { root, notebook: input.notebook, process };
      sessions.set(key(input), session);
      try {
        await process.start(target.projectRoot, target.absolutePath);
        if (disposed || (await selected(input, context)) !== root) {
          await process.stop();
          throw denied();
        }
        return snapshot(input);
      } catch (error) {
        await process.stop();
        sessions.delete(key(input));
        if (error instanceof Error && /^MARIMO_[A-Z_]+:/.test(error.message)) throw error;
        // oxlint-disable-next-line preserve-caught-error -- Do not serialize private host/provider failure contents across plugin RPC.
        throw new Error(
          "MARIMO_START_FAILED: Could not start the notebook. Check the selected computer's Python environment and try again.",
        );
      }
    }),
  );
  server.handle(stopNotebook, (input, context) =>
    exclusive(input, async () => {
      await checked(input, context);
      const session = sessions.get(key(input));
      if (session) await session.process.stop();
      sessions.delete(key(input));
      return stopped();
    }),
  );
  server.handle(openNotebook, (input, context) =>
    exclusive(input, async () => {
      await checked(input, context);
      const session = sessions.get(key(input));
      if (!session || session.process.status() !== "running")
        throw new Error("MARIMO_NOT_RUNNING: Start the notebook before opening its editor.");
      return { url: session.process.open() };
    }),
  );
  const removeArchive = server.on("workspace.archived", async ({ workspace }) => {
    const scope = { projectId: workspace.projectId, workspaceId: workspace.id };
    await exclusive(scope, async () => {
      await sessions.get(key(scope))?.process.stop();
      sessions.delete(key(scope));
    });
  });
  return async () => {
    disposed = true;
    removeArchive();
    await Promise.allSettled(pending.values());
    await Promise.all([...sessions.values()].map((session) => session.process.stop()));
    sessions.clear();
  };
}

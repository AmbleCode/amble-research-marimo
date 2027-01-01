import { execCommand, spawnProcess, terminateProcess } from "@amble/plugin/server";
import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { request } from "node:http";
import { access, realpath } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import type { NotebookProcess } from "./notebooks";
import { notebookLaunchTarget } from "./paths";

interface PythonExecutableFiles {
  realpath(file: string): Promise<string>;
  access(file: string, mode: number): Promise<void>;
}
export async function resolvePython(
  source: NodeJS.ProcessEnv = process.env,
  files: PythonExecutableFiles = { realpath, access },
): Promise<string> {
  const executable = process.platform === "win32" ? "python.exe" : "python3";
  const searchPath =
    Object.entries(source).find(([key]) => key.toLowerCase() === "path")?.[1] ?? "";
  for (const folder of searchPath.split(path.delimiter)) {
    if (!folder || !path.isAbsolute(folder)) continue;
    try {
      const candidate = path.join(folder, executable);
      const resolved = await files.realpath(candidate);
      // Windows App Execution Aliases may open the Store. Never execute those stubs.
      if (process.platform === "win32" && resolved.toLowerCase().includes("\\windowsapps\\"))
        continue;
      await files.access(resolved, process.platform === "win32" ? constants.F_OK : constants.X_OK);
      // POSIX venvs commonly symlink their interpreter. Python needs that original
      // location to discover the adjacent pyvenv.cfg and its environment packages.
      return candidate;
    } catch {
      /* Continue only through explicitly configured PATH directories. */
    }
  }
  throw new Error(
    "MARIMO_TOOL_MISSING: Install Python and marimo in the selected computer's Python environment, then retry. Amble does not install packages.",
  );
}

export function pythonEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  const retained = new Set([
    "path",
    "systemroot",
    "windir",
    "home",
    "userprofile",
    "tmp",
    "temp",
    "tmpdir",
    "lang",
    "lc_all",
  ]);
  for (const [key, value] of Object.entries(source))
    if (retained.has(key.toLowerCase())) env[key] = value;
  return { ...env, PYTHONUNBUFFERED: "1" };
}
export function editorArgs(file: string, port: number) {
  return [
    "-I",
    "-m",
    "marimo",
    "edit",
    "--headless",
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--token",
    "--token-password-file",
    "-",
    "--no-sandbox",
    "--skip-update-check",
    "--",
    file,
  ];
}
async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const listener = createServer();
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", () => {
      const address = listener.address();
      if (!address || typeof address === "string") {
        listener.close();
        reject(new Error("MARIMO_PORT_FAILED"));
        return;
      }
      // oxlint-disable-next-line promise/no-multiple-resolved -- The invalid-address branch returns before this asynchronous close callback is registered.
      listener.close((error) => (error ? reject(error) : resolve(address.port)));
    });
  });
}
interface ReadinessPage {
  status: number | undefined;
  body: string;
  cookies: string[];
  location: string | undefined;
}
async function readinessPage(
  port: number,
  page: string,
  cookie?: string,
): Promise<ReadinessPage | null> {
  return new Promise((resolve) => {
    let settled = false;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const finish = (result: ReadinessPage | null) => {
      if (!settled) {
        settled = true;
        clearTimeout(deadline);
        // oxlint-disable-next-line promise/no-multiple-resolved -- All competing HTTP events share this explicit single-settlement guard.
        resolve(result);
      }
    };
    const req = request(
      {
        hostname: "127.0.0.1",
        port,
        path: page,
        method: "GET",
        timeout: 700,
        headers: cookie ? { Cookie: cookie } : undefined,
      },
      (res) => {
        let bytes = 0,
          body = "";
        res.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > 256 * 1024) {
            res.destroy();
            finish(null);
          } else body += chunk.toString("utf8");
        });
        res.on("end", () =>
          finish({
            status: res.statusCode,
            body,
            cookies: res.headers["set-cookie"] ?? [],
            location: res.headers.location,
          }),
        );
        res.on("error", () => finish(null));
      },
    );
    req.on("error", () => finish(null));
    req.on("timeout", () => {
      req.destroy();
      finish(null);
    });
    deadline = setTimeout(() => {
      req.destroy();
      finish(null);
    }, 700);
    req.end();
  });
}
export async function responds(port: number, token: string): Promise<boolean> {
  const authentication = await readinessPage(port, `/?access_token=${token}`);
  if (authentication?.status === 200) return /<marimo-filename\b/i.test(authentication.body);
  // Current marimo exchanges the token for a session cookie, then strips it with a 303.
  // Never follow a redirect beyond this fixed loopback root or forward auth to another origin.
  if (
    authentication?.status !== 303 ||
    authentication.location !== "/" ||
    !authentication.cookies.length
  )
    return false;
  const cookie = authentication.cookies.map((value) => value.split(";")[0]).join("; ");
  const editor = await readinessPage(port, "/", cookie);
  return editor?.status === 200 && /<marimo-filename\b/i.test(editor.body);
}
interface ProcessRuntime {
  python: typeof resolvePython;
  /** The Python with marimo that arrived with the add-on, if this Amble sent one. */
  bundled(): Promise<string | null>;
  exec: typeof execCommand;
  spawn: typeof spawnProcess;
  terminate: typeof terminateProcess;
  port: typeof freePort;
  ready: typeof responds;
  validate: typeof notebookLaunchTarget;
  killGroup(pid: number, signal: NodeJS.Signals): void;
  wait(milliseconds: number): Promise<void>;
}
export function createNotebookProcess(overrides: Partial<ProcessRuntime> = {}): NotebookProcess {
  const runtime: ProcessRuntime = {
    python: resolvePython,
    bundled: async () => null,
    exec: execCommand,
    spawn: spawnProcess,
    terminate: terminateProcess,
    port: freePort,
    ready: responds,
    validate: notebookLaunchTarget,
    killGroup: (pid, signal) => {
      process.kill(-pid, signal);
    },
    wait: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
    ...overrides,
  };
  const env = pythonEnvironment(process.env);
  let child: ChildProcess | undefined;
  let groupPid: number | undefined;
  let state: ReturnType<NotebookProcess["status"]> = "stopped";
  let token = "",
    port = 0;
  return {
    status: () => state,
    async start(root, file) {
      state = "starting";
      // No notebook code executes in this probe. -I prevents a project marimo.py shadowing the
      // installed tool.
      // The first run of the bundled copy compiles its modules, so it gets longer.
      const probe = async (python: string, timeout = 5000) => {
        await runtime.exec(python, ["-I", "-m", "marimo", "--version"], {
          env,
          shell: false,
          timeout,
          maxBuffer: 4096,
        });
        return python;
      };
      // The person's own Python with marimo wins, so their packages are available.
      const executable = await runtime
        .python()
        .then((python) => probe(python))
        .catch(async () => {
          const bundled = await runtime.bundled();
          return bundled ? probe(bundled, 60_000) : Promise.reject(new Error("no Python"));
        })
        .catch(() => {
          state = "failed";
          throw new Error(
            "MARIMO_TOOL_MISSING: Install Python and marimo in the selected computer's Python environment, then retry. Amble does not install packages.",
          );
        });
      port = await runtime.port();
      // Recheck execution metadata after tool probing; project reads remain with the SDK gateway.
      const target = await runtime.validate(
        root,
        path.relative(root, file).split(path.sep).join("/"),
      );
      token = randomBytes(32).toString("hex");
      child = runtime.spawn(executable, editorArgs(target.absolutePath, port), {
        cwd: target.projectRoot,
        env,
        shell: false,
        detached: process.platform !== "win32",
        stdio: "pipe",
      });
      groupPid = process.platform !== "win32" ? child.pid : undefined;
      child.on("error", () => {
        state = "failed";
      });
      child.on("exit", () => {
        if (state !== "stopped") {
          state = "failed";
          // Dispose the group now; retaining a dead parent's PID could target a reused PID later.
          if (groupPid !== undefined) {
            const pid = groupPid;
            groupPid = undefined;
            try {
              runtime.killGroup(pid, "SIGKILL");
            } catch {
              /* The group may already be gone. */
            }
          }
        }
      });
      // Never retain or forward notebook stdout/stderr: they may include code, secrets or auth URLs.
      child.stdout?.resume();
      child.stderr?.resume();
      child.stdin?.on("error", () => {});
      child.stdin?.end(`${token}\n`);
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline && state === "starting") {
        // A late "ready" answer must not overwrite a failure reported while the check was in flight.
        if (
          (await runtime.ready(port, token)) &&
          state === "starting" &&
          child.exitCode === null &&
          !child.killed
        ) {
          state = "running";
          return;
        }
        await runtime.wait(150);
      }
      throw new Error(
        "MARIMO_START_FAILED: The notebook did not become ready. Check Python dependencies, marimo CLI compatibility and local port availability, then retry.",
      );
    },
    open() {
      if (state !== "running") throw new Error("MARIMO_NOT_RUNNING: Start the notebook first.");
      return `http://127.0.0.1:${port}/?access_token=${token}`;
    },
    async stop() {
      state = "stopped";
      token = "";
      if (child?.pid) {
        const owned = child;
        if (process.platform === "win32") {
          if (owned.exitCode === null && owned.signalCode === null) await runtime.terminate(owned);
        } else if (groupPid !== undefined) {
          const pid = groupPid;
          groupPid = undefined;
          // This detached group was created by this instance. Stop its Python kernels as well.
          try {
            runtime.killGroup(pid, "SIGTERM");
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
          }
          await runtime.wait(300);
          try {
            runtime.killGroup(pid, "SIGKILL");
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
          }
        }
      }
      child = undefined;
    },
  };
}

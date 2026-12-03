import { EventEmitter } from "node:events";
import path from "node:path";
import type { ChildProcess } from "node:child_process";
import { mkdtemp, mkdir, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { expect, test, vi } from "vitest";
import { createNotebookProcess, resolvePython } from "./process";

test("missing Python or marimo reports recovery without spawning or leaking provider error text", async () => {
  const spawn = vi.fn();
  const process = createNotebookProcess({
    python: async () => "/python",
    exec: vi.fn().mockRejectedValue(new Error("secret /outside/path")),
    spawn,
  });
  await expect(process.start("/project", "/project/notebook.py")).rejects.toThrow(
    "MARIMO_TOOL_MISSING",
  );
  expect(spawn).not.toHaveBeenCalled();
  expect(process.status()).toBe("failed");
  await process.stop();
  expect(process.status()).toBe("stopped");
});
test("readiness requires actual responder, token stays out of argv/status, cleanup targets only owned process", async () => {
  const root = path.resolve("project"),
    file = path.join(root, "note & $().py");
  const child = Object.assign(new EventEmitter(), {
    pid: 98765,
    exitCode: null,
    signalCode: null,
    killed: false,
    stdout: { resume: vi.fn() },
    stderr: { resume: vi.fn() },
    stdin: { on: vi.fn(), end: vi.fn() },
  });
  const spawn = vi.fn().mockReturnValue(child),
    terminate = vi.fn().mockResolvedValue(undefined),
    exec = vi.fn().mockResolvedValue({ stdout: "0.20", stderr: "" }),
    killGroup = vi.fn();
  const runtime = createNotebookProcess({
    python: async () => "/installed/python",
    exec,
    spawn,
    terminate,
    port: async () => 45678,
    ready: async () => true,
    validate: async () => ({ absolutePath: file, projectRoot: root }),
    killGroup,
    wait: async () => {},
  });
  await runtime.start(root, file);
  expect(runtime.status()).toBe("running");
  const [command, args, options] = spawn.mock.calls[0];
  expect(command).toBe("/installed/python");
  expect(options).toMatchObject({ shell: false, cwd: root, stdio: "pipe" });
  const url = new URL(runtime.open());
  expect(url.hostname).toBe("127.0.0.1");
  const token = url.searchParams.get("access_token")!;
  expect(token).toHaveLength(64);
  expect(args).not.toContain(token);
  expect(child.stdin.end).toHaveBeenCalledWith(`${token}\n`);
  await runtime.stop();
  await runtime.stop();
  if (process.platform === "win32")
    expect(terminate).toHaveBeenCalledExactlyOnceWith(child as unknown as ChildProcess);
  else
    expect(killGroup.mock.calls).toEqual([
      [98765, "SIGTERM"],
      [98765, "SIGKILL"],
    ]);
  expect(runtime.status()).toBe("stopped");
  expect(() => runtime.open()).toThrow("MARIMO_NOT_RUNNING");
});
test("execution metadata denial prevents spawn even when installed Python passes probing", async () => {
  const spawn = vi.fn();
  const runtime = createNotebookProcess({
    python: async () => "/python",
    exec: vi.fn().mockResolvedValue({ stdout: "", stderr: "" }),
    port: async () => 45678,
    validate: async () => {
      throw new Error("MARIMO_PATH_DENIED: Link replaced.");
    },
    spawn,
  });
  await expect(
    runtime.start(path.resolve("project"), path.resolve("project/n.py")),
  ).rejects.toThrow("MARIMO_PATH_DENIED");
  expect(spawn).not.toHaveBeenCalled();
  await runtime.stop();
});
test("empty or relative-only executable search paths fail closed without trying a Store alias", async () => {
  await expect(resolvePython({ PATH: "" })).rejects.toThrow("MARIMO_TOOL_MISSING");
  await expect(resolvePython({ PATH: "." })).rejects.toThrow("MARIMO_TOOL_MISSING");
});
test("Python search validates the canonical executable while retaining the selected venv location", async () => {
  const folder = path.resolve("chosen-venv", process.platform === "win32" ? "Scripts" : "bin");
  const executable = process.platform === "win32" ? "python.exe" : "python3";
  const candidate = path.join(folder, executable),
    canonical = path.resolve("base-python", executable);
  const realpath = vi.fn().mockResolvedValue(canonical),
    access = vi.fn().mockResolvedValue(undefined);
  expect(await resolvePython({ PATH: folder }, { realpath, access })).toBe(candidate);
  expect(realpath).toHaveBeenCalledExactlyOnceWith(candidate);
  expect(access.mock.calls[0][0]).toBe(canonical);
});
test.skipIf(process.platform === "win32")(
  "a real symlinked POSIX venv executable preserves its pyvenv.cfg location",
  async () => {
    const temporary = await mkdtemp(path.join(tmpdir(), "amble-marimo-venv-"));
    try {
      const folder = path.join(temporary, "venv", "bin");
      await mkdir(folder, { recursive: true });
      const base = path.join(temporary, "base-python");
      await writeFile(base, "#!/bin/sh\nexit 0\n", { mode: 0o700 });
      await writeFile(path.join(temporary, "venv", "pyvenv.cfg"), "home = base\n");
      await symlink(base, path.join(folder, "python3"));
      expect(await resolvePython({ PATH: folder })).toBe(path.join(folder, "python3"));
    } finally {
      const safe =
        path.dirname(temporary) === path.resolve(tmpdir()) &&
        path.basename(temporary).startsWith("amble-marimo-venv-");
      expect(safe).toBe(true);
      if (safe) await rm(temporary, { recursive: true, force: true });
    }
  },
);

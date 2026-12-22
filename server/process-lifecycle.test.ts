import { EventEmitter } from "node:events";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createNotebookProcess, editorArgs, pythonEnvironment, resolvePython } from "./process";

afterEach(() => vi.useRealTimers());

function fakeChild() {
  return Object.assign(new EventEmitter(), {
    pid: 4242,
    exitCode: null as number | null,
    signalCode: null,
    killed: false,
    stdout: { resume: vi.fn() },
    stderr: { resume: vi.fn() },
    stdin: { on: vi.fn(), end: vi.fn() },
  });
}
function runtime(overrides: Parameters<typeof createNotebookProcess>[0] = {}) {
  const child = fakeChild();
  const spawn = vi.fn().mockReturnValue(child);
  const killGroup = vi.fn();
  const exec = vi.fn().mockResolvedValue({ stdout: "0.20", stderr: "" });
  const root = path.resolve("project");
  const file = path.join(root, "n.py");
  const process_ = createNotebookProcess({
    python: async () => "/py",
    exec,
    spawn,
    terminate: vi.fn().mockResolvedValue(undefined),
    port: async () => 41000,
    ready: async () => true,
    validate: async () => ({ absolutePath: file, projectRoot: root }),
    killGroup,
    wait: async () => {},
    ...overrides,
  });
  return { child, spawn, killGroup, exec, process: process_, root, file };
}

describe("startup", () => {
  it("probes marimo in isolated mode without a shell and with a short timeout", async () => {
    const r = runtime();
    await r.process.start(r.root, r.file);
    expect(r.exec).toHaveBeenCalledWith(
      "/py",
      ["-I", "-m", "marimo", "--version"],
      expect.objectContaining({ shell: false, timeout: 5000, maxBuffer: 4096 }),
    );
    await r.process.stop();
  });
  it("starts in the stopped state and is `starting` while waiting for readiness", async () => {
    let release!: (value: boolean) => void;
    const r = runtime({ ready: () => new Promise<boolean>((resolve) => (release = resolve)) });
    expect(r.process.status()).toBe("stopped");
    const started = r.process.start(r.root, r.file);
    await vi.waitFor(() => expect(r.spawn).toHaveBeenCalled());
    expect(r.process.status()).toBe("starting");
    expect(() => r.process.open()).toThrow(/MARIMO_NOT_RUNNING/);
    release(true);
    await started;
    expect(r.process.status()).toBe("running");
    await r.process.stop();
  });
  it("gives up after ten seconds of failed readiness checks with a recovery message", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const r = runtime({
      ready: async () => false,
      wait: async (milliseconds) => void vi.setSystemTime(Date.now() + milliseconds),
    });
    await expect(r.process.start(r.root, r.file)).rejects.toThrow(
      /^MARIMO_START_FAILED: The notebook did not become ready/,
    );
    expect(r.process.status()).toBe("starting");
    await r.process.stop();
    expect(r.process.status()).toBe("stopped");
  });
  it("a notebook server that exits while starting is failed, and its group is killed once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const r = runtime({
      ready: async () => false,
      wait: async (milliseconds) => {
        vi.setSystemTime(Date.now() + milliseconds);
        r.child.emit("exit", 1);
      },
    });
    await expect(r.process.start(r.root, r.file)).rejects.toThrow(/MARIMO_START_FAILED/);
    expect(r.process.status()).toBe("failed");
    if (process.platform !== "win32") expect(r.killGroup.mock.calls).toEqual([[4242, "SIGKILL"]]);
    await r.process.stop();
  });
  it("a responder is not enough if the child already exited", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const r = runtime({
      ready: async () => true,
      wait: async (milliseconds) => void vi.setSystemTime(Date.now() + milliseconds),
    });
    r.child.exitCode = 1;
    await expect(r.process.start(r.root, r.file)).rejects.toThrow(/MARIMO_START_FAILED/);
    expect(r.process.status()).not.toBe("running");
    await r.process.stop();
  });
  it("a spawn error marks the session failed", async () => {
    let release!: (value: boolean) => void;
    const r = runtime({ ready: () => new Promise<boolean>((resolve) => (release = resolve)) });
    const started = r.process.start(r.root, r.file);
    await vi.waitFor(() => expect(r.spawn).toHaveBeenCalled());
    r.child.emit("error", new Error("spawn ENOENT"));
    expect(r.process.status()).toBe("failed");
    release(true);
    await started.catch(() => {});
    expect(r.process.status()).toBe("failed");
    await r.process.stop();
  });
  it("a probe failure never reaches spawn and reports the missing-tool message only", async () => {
    const r = runtime({ exec: vi.fn().mockRejectedValue(new Error("/secret/path")) as never });
    await expect(r.process.start(r.root, r.file)).rejects.toThrow(/^MARIMO_TOOL_MISSING/);
    await expect(r.process.start(r.root, r.file)).rejects.not.toThrow(/secret/);
    expect(r.spawn).not.toHaveBeenCalled();
  });
  it("spawns with a minimal environment, loopback only, in a new process group where supported", async () => {
    const r = runtime();
    await r.process.start(r.root, r.file);
    const [, args, options] = r.spawn.mock.calls[0];
    expect(args).toEqual(editorArgs(r.file, 41000));
    expect(options.env).toEqual(pythonEnvironment(process.env));
    expect(options.detached).toBe(process.platform !== "win32");
    expect(options.cwd).toBe(r.root);
    expect(r.child.stdout.resume).toHaveBeenCalled();
    expect(r.child.stderr.resume).toHaveBeenCalled();
    await r.process.stop();
  });
  it("each start mints a different token and the URL carries it exactly once", async () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const r = runtime();
      await r.process.start(r.root, r.file);
      const url = new URL(r.process.open());
      tokens.add(url.searchParams.get("access_token")!);
      expect(url.origin).toBe("http://127.0.0.1:41000");
      expect([...url.searchParams.keys()]).toEqual(["access_token"]);
      await r.process.stop();
    }
    expect(tokens.size).toBe(3);
  });
  it("forgets the token on stop", async () => {
    const r = runtime();
    await r.process.start(r.root, r.file);
    const url = r.process.open();
    await r.process.stop();
    expect(() => r.process.open()).toThrow();
    expect(url).toContain("access_token=");
  });
});

describe("editor arguments and environment", () => {
  it("bind the loopback address, read the token from stdin and separate the filename", () => {
    const args = editorArgs("-rf; $(x).py", 123);
    expect(args.slice(0, 3)).toEqual(["-I", "-m", "marimo"]);
    expect(args).toContain("127.0.0.1");
    expect(args[args.indexOf("--port") + 1]).toBe("123");
    expect(args[args.indexOf("--token-password-file") + 1]).toBe("-");
    expect(args.at(-2)).toBe("--");
    expect(args.at(-1)).toBe("-rf; $(x).py");
    expect(args).not.toContain("0.0.0.0");
  });
  it("environment keeps only the allow-listed names, whatever their case", () => {
    const env = pythonEnvironment({
      Path: "/bin",
      HOME: "/home/u",
      TEMP: "/tmp",
      LANG: "en",
      OPENAI_API_KEY: "sk-x",
      GITHUB_TOKEN: "t",
      AWS_SECRET_ACCESS_KEY: "s",
      PYTHONPATH: "/evil",
      PYTHONSTARTUP: "/evil.py",
    });
    expect(Object.keys(env).sort()).toEqual(
      ["HOME", "LANG", "MARIMO_SKIP_UPDATE_CHECK", "Path", "PYTHONUNBUFFERED", "TEMP"].sort(),
    );
    expect(env.MARIMO_SKIP_UPDATE_CHECK).toBe("1");
  });
});

describe("python lookup", () => {
  const executable = process.platform === "win32" ? "python.exe" : "python3";
  it("reads PATH whatever its capitalisation and skips directories without an executable", async () => {
    const first = path.resolve("a"),
      second = path.resolve("b");
    const realpath = vi.fn(async (file: string) => {
      if (file.startsWith(first)) throw new Error("ENOENT");
      return file;
    });
    const access = vi.fn().mockResolvedValue(undefined);
    expect(
      await resolvePython({ Path: [first, second].join(path.delimiter) }, { realpath, access }),
    ).toBe(path.join(second, executable));
  });
  it("skips an executable that is not runnable", async () => {
    const folder = path.resolve("only");
    await expect(
      resolvePython(
        { PATH: folder },
        {
          realpath: async (f) => f,
          access: async () => {
            throw new Error("EACCES");
          },
        },
      ),
    ).rejects.toThrow(/MARIMO_TOOL_MISSING/);
  });
  it("the recovery message tells the user Amble does not install packages", async () => {
    await expect(resolvePython({})).rejects.toThrow(/Amble does not install packages/);
  });
});

import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { bundledPython } from "./runtime";

describe("the Python that arrives with the add-on", () => {
  let root = "";
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("is unpacked from the downloaded archive once", async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "marimo-runtime-"));
    const relative = process.platform === "win32" ? "python/python.exe" : "python/bin/python3";
    await mkdir(path.join(root, "plugin", "installed-files"), { recursive: true });
    await mkdir(path.join(root, "source", path.dirname(relative)), { recursive: true });
    await writeFile(path.join(root, "source", relative), "python");
    // Relative paths: any tar, including a GNU one on Windows, reads them.
    execFileSync(
      "tar",
      ["-czf", "plugin/installed-files/runtime.tar.gz", "-C", "source", "python"],
      { cwd: root },
    );
    const find = bundledPython({
      pluginDirectory: path.join(root, "plugin"),
      dataDirectory: path.join(root, "data"),
    });
    const python = await find();
    expect(python && (await readFile(python, "utf8"))).toBe("python");
    expect(await find()).toBe(python);
  });

  it("is absent on an Amble that sent none", async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "marimo-runtime-"));
    expect(await bundledPython({ pluginDirectory: root, dataDirectory: root })()).toBeNull();
    expect(await bundledPython({})()).toBeNull();
  });
});

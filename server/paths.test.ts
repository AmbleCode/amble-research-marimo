import { mkdtemp, mkdir, writeFile, symlink, link, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { notebookLaunchTarget } from "./paths";
import { editorArgs, pythonEnvironment } from "./process";

test("real filesystem rejects escaping junctions/symlinks, hardlinks and traversal", async () => {
  const temporary = await mkdtemp(path.join(tmpdir(), "amble-marimo-paths-"));
  const root = path.join(temporary, "project"),
    outside = path.join(temporary, "outside");
  try {
    await mkdir(root);
    await mkdir(outside);
    await writeFile(path.join(root, "notebook.py"), "draft preserved");
    await writeFile(path.join(outside, "secret.py"), "secret");
    await symlink(
      outside,
      path.join(root, "escape"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await expect(notebookLaunchTarget(root, "escape/secret.py")).rejects.toThrow(
      "MARIMO_PATH_DENIED",
    );
    await expect(notebookLaunchTarget(root, "../outside/secret.py")).rejects.toThrow();
    await link(path.join(outside, "secret.py"), path.join(root, "hardlink.py"));
    await expect(notebookLaunchTarget(root, "hardlink.py")).rejects.toThrow("MARIMO_PATH_DENIED");
    expect(await notebookLaunchTarget(root, "notebook.py")).toMatchObject({
      absolutePath: path.join(root, "notebook.py"),
    });
  } finally {
    const safe =
      path.dirname(temporary) === path.resolve(tmpdir()) &&
      path.basename(temporary).startsWith("amble-marimo-paths-");
    expect(safe).toBe(true);
    if (safe) await rm(temporary, { recursive: true, force: true });
  }
});
test("fixed argv separates filenames from options; process environment excludes credentials", () => {
  const file = "C:/project/name & echo secret.py";
  const args = editorArgs(file, 49123);
  expect(args).toEqual([
    "-I",
    "-m",
    "marimo",
    "edit",
    "--headless",
    "--host",
    "127.0.0.1",
    "--port",
    "49123",
    "--token",
    "--token-password-file",
    "-",
    "--no-sandbox",
    "--skip-update-check",
    "--",
    file,
  ]);
  expect(args).not.toContain("--no-token");
  expect(args).not.toContain("--sandbox");
  expect(
    pythonEnvironment({
      PATH: "tools",
      SystemRoot: "win",
      OPENAI_API_KEY: "secret",
      MARIMO_TOKEN: "secret",
      PYTHONPATH: "untrusted",
    }),
  ).toEqual({
    PATH: "tools",
    SystemRoot: "win",
    MARIMO_SKIP_UPDATE_CHECK: "1",
    PYTHONUNBUFFERED: "1",
  });
});

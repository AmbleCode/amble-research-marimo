import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { notebookPath } from "../shared/notebooks";

/** Defense in depth around launching a file already read by the host gateway.
 * No notebook contents are read here. Python execution remains trusted Owner code. */
export async function notebookLaunchTarget(root: string, file: string) {
  notebookPath.parse(file);
  const projectRoot = await realpath(root);
  let target = projectRoot;
  const parts = file.split("/");
  for (let index = 0; index < parts.length; index++) {
    target = path.join(target, parts[index]);
    const info = await lstat(target);
    if (
      info.isSymbolicLink() ||
      (index < parts.length - 1 ? !info.isDirectory() : !info.isFile() || info.nlink !== 1)
    ) {
      throw new Error(
        "MARIMO_PATH_DENIED: Notebook paths must use regular project files and folders.",
      );
    }
    const canonical = await realpath(target);
    const relative = path.relative(projectRoot, canonical);
    if (
      !relative ||
      relative === ".." ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative)
    ) {
      throw new Error("MARIMO_PATH_DENIED: Notebook paths must stay within this workspace.");
    }
  }
  return { absolutePath: target, projectRoot };
}

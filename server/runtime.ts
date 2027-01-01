import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** The Python and marimo Amble downloads with the add-on (`installFiles` in amble-plugin.json). */
export const BUNDLED_MARIMO_VERSION = "0.26.1";

export interface RuntimePlaces {
  pluginDirectory?: string | undefined;
  dataDirectory?: string | undefined;
}

/** Unpacks the downloaded archive once and returns its Python, or null when there is none. */
export function bundledPython(
  places: RuntimePlaces,
  platform: NodeJS.Platform = process.platform,
): () => Promise<string | null> {
  let pending: Promise<string | null> | null = null;
  const unpack = async (): Promise<string | null> => {
    if (!places.pluginDirectory || !places.dataDirectory) return null;
    const relative = platform === "win32" ? ["python", "python.exe"] : ["python", "bin", "python3"];
    const root = path.join(places.dataDirectory, "runtime");
    const target = path.join(root, BUNDLED_MARIMO_VERSION);
    const python = path.join(target, ...relative);
    if (existsSync(python)) return python;
    const archive = path.join(places.pluginDirectory, "installed-files", "runtime.tar.gz");
    if (!existsSync(archive)) return null;
    const staging = path.join(root, `.unpacking-${process.pid}`);
    await rm(staging, { recursive: true, force: true });
    await mkdir(staging, { recursive: true });
    try {
      // Windows' own tar by full path: a GNU tar earlier on PATH reads "C:" as a remote host.
      const tar =
        platform === "win32"
          ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
          : "tar";
      await run(tar, ["-xzf", archive, "-C", staging], { timeout: 300_000, windowsHide: true });
      if (!existsSync(path.join(staging, ...relative))) return null;
      // Only one version is kept.
      for (const name of await readdir(root))
        if (!name.startsWith(".")) await rm(path.join(root, name), { recursive: true, force: true });
      await rename(staging, target);
      return python;
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  };
  return () => {
    // A failure is not remembered: the next start tries again.
    pending ??= unpack()
      .catch(() => null)
      .then((found) => {
        if (!found) pending = null;
        return found;
      });
    return pending;
  };
}
